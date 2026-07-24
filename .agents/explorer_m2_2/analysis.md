# Analysis Report: ExtendScript Host Integration (R1 & R3)

**Agent**: Explorer 2 (Milestone 2)  
**Target Project**: Adobe Premiere Pro Text-Based Editing Extension (`extensao_premiere_whisper`)  
**Date**: 2026-07-23  

---

## 1. Executive Summary

This report presents a thorough investigation of the ExtendScript Host Integration for Milestone 2 (Requirements R1 & R3). It details the architectural mapping between CEP HTML/JS panel frontend and ExtendScript JSX host backend, the mechanics of batch ripple deletion, reverse chronological timestamp sorting, inward/outward frame snapping mathematics, and linked track selection (A1 only vs A1+V1 linked).

All existing unit and integration test suites (67 tests across Tiers 1–4) pass successfully in `1694ms`.

---

## 2. File Topology & Codebase Mapping

| Requirement / Function | Primary Location | Key Methods / Functions |
|---|---|---|
| CEP EvalScript Bridge | `js/main.js` | `buildEvalCall()`, `evalExt()`, `rippleDeleteRanges()` |
| Track Selection Manager | `js/track-selection.js` | `TrackSelectionManager()`, `toggleLinkedTracks()`, `formatExtendScriptParams()` |
| ExtendScript Host Logic | `jsx/whisper-api.jsx` | `rippleDeleteRangeExt()`, `rippleDeleteRangesExt()`, `tryExtractInOut()`, `qeRazorAllAtTimecode()`, `snapSecToFrameInwardStart()`, `snapSecToFrameInwardEnd()` |
| Legacy Host & Audio Export | `host/index.jsx` | `verificarSequenciaExt()`, `verificarDependenciasExt()`, `exportarAudioExt()` |
| CEP Manifest | `CSXS/manifest.xml` | Line 28: `<ScriptPath>./jsx/whisper-api.jsx</ScriptPath>` |

---

## 3. Detailed Technical Analysis

### 3.1 CEP Panel to ExtendScript Communication (`evalScript` Pattern)

1. **Invocation Pattern**:
   - CEP Panel JS invokes host scripts via `csInterface.evalScript(script, callback)`.
   - `buildEvalCall(fnName, args)` in `js/main.js:258-264` serializes parameters by escaping backslashes, double quotes, and newlines:
     ```javascript
     function buildEvalCall(fnName, args) {
       var escaped = (args || []).map(function (a) {
         return '"' + String(a).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
       });
       return fnName + '(' + escaped.join(', ') + ')';
     }
     ```
2. **Payload & Return Value Contract**:
   - Complex data structures (such as track selection payloads or batch cut arrays) are passed as JSON-serialized strings.
   - ExtendScript host functions always return a JSON string produced by `jsonOk(obj)` (`jsx/whisper-api.jsx:42`) or `jsonErr(msg)` (`jsx/whisper-api.jsx:46`).
   - `evalExt(script, timeoutMs)` in `js/main.js` returns a JavaScript `Promise` that resolves to the parsed JSON response object.

3. **ECMAScript 3 Compatibility**:
   - ExtendScript runs in Adobe's ES3 engine. Functions in `jsx/whisper-api.jsx` strictly avoid ES6+ constructs (no `let`/`const`, no arrow functions, no template literals, no `Promise`).

---

### 3.2 Batch Cut Arrays & Reverse Chronological Sorting (End to Start)

1. **Problem Statement**:
   - Deleting a timeline range $[t_1, t_2]$ with duration $\Delta t = t_2 - t_1$ causes all timeline content after $t_2$ to shift left by $\Delta t$.
   - If cut ranges are processed in chronological order (start to end), executing earlier cuts invalidates all subsequent word/clip timecode locations on the timeline.

2. **Reverse Chronological Sorting Algorithm**:
   - Cut arrays must be sorted in **descending order by start time** ($t_{start}$ descending / right-to-left / end-to-start).
   - Executing cuts from the end of the timeline towards the start ensures that timeline shifts only affect media to the right of the cut point. All timestamps prior to the current cut point remain $100\%$ accurate and stable.

3. **Implementation In Codebase**:
   - **Client JS (`js/main.js:662`)**:
     ```javascript
     var ordered = ranges.slice().sort(function (a, b) { return b.start - a.start; });
     ```
   - **ExtendScript (`jsx/whisper-api.jsx:1671-1673`)**:
     ```javascript
     ranges.sort(function (a, b) {
         return parseFloat(b.start) - parseFloat(a.start);
     });
     ```
   - **Filler Detector (`js/filler-detector.js:77-80`)**: `getBatchRippleDeleteRanges()` formats ranges sorted descending by start time.

---

### 3.3 Frame Snapping Mathematics (Inward vs Outward)

Whisper transcript timestamps are floating-point seconds. Premiere Pro timelines operate on discrete frame boundaries based on sequence FPS ($23.976, 25, 29.97, 30, 59.94, 60$).

1. **Outward Frame Snapping (`snapMode = 'out'`)**:
   - Used for **silences** between speech.
   - Standard rounding / padding outward (`snapSecToFrame(sec, fps) = Math.round(sec * fps) / fps`).
   - Ensures zero leftover noise floor in deleted gaps.

2. **Inward Frame Snapping (`snapMode = 'in'`)**:
   - Used for **word / filler deletion**.
   - Snaps **inward into the cut range** so that adjacent desired speech is NEVER clipped.
   - Implementation in `jsx/whisper-api.jsx:1051-1059`:
     ```javascript
     function snapSecToFrameInwardStart(sec, fps) {
         if (!fps || fps < 1) fps = 30;
         return Math.ceil(Math.max(0, sec) * fps - 1e-9) / fps;
     }

     function snapSecToFrameInwardEnd(sec, fps) {
         if (!fps || fps < 1) fps = 30;
         return Math.floor(sec * fps + 1e-9) / fps;
     }
     ```
   - `Math.ceil` for start time moves the cut start point to the right (inside the cut interval).
   - `Math.floor` for end time moves the cut end point to the left (inside the cut interval).
   - Epsilon adjustment (`- 1e-9` and `+ 1e-9`) guards against floating-point representation drift.
   - Minimum duration guarantee: if `cutEnd <= cutStart`, `cutEnd` is set to `cutStart + (1.0 / fps)` (at least 1 frame).

---

### 3.4 ExtendScript Implementation of Ripple Delete & Linked Track Support

1. **Multi-Tier Execution Fallback**:
   - **Tier 1: QE Extract (`tryExtractInOut`)**:
     - Sets sequence In/Out points via DOM (`seq.setInPoint`, `seq.setOutPoint`) or QE.
     - Calls `qeSeq.extract()`, which natively performs ripple deletion across unlocked tracks.
   - **Tier 2: QE Timecode Razor + Removal (`qeRazorAllAtTimecode`)**:
     - Converts `cutStart` and `cutEnd` to non-drop timecode string `"HH:MM:SS:FF"` via `secondsToTimecode(sec, fps)`.
     - Calls `vt.razor(tc)` and `at.razor(tc)` on unlocked tracks, then removes items with `qeRemoveItemsInRange()`.
   - **Tier 3: DOM Remove Fallback (`domRemoveItemsInRange`)**:
     - Uses DOM `clip.remove(true, true)` on targeted track clips.

2. **Linked Track Selection (R3)**:
   - Managed via `TrackSelectionManager` (`js/track-selection.js`):
     - `AUDIO_ONLY`: `includeLinkedVideo: false`, targets `['A1']`.
     - `LINKED_AUDIO_VIDEO`: `includeLinkedVideo: true`, targets `['A1', 'V1']`.
   - Track locking mechanism:
     - In `AUDIO_ONLY` mode, unlinked video tracks (V1, V2, etc.) can be locked (`vt.isLocked = true`) prior to ripple deletion so `qeSeq.extract()` only ripples audio track A1.
     - In `LINKED_AUDIO_VIDEO` mode, video track V1 remains unlocked (`vt.isLocked = false`), allowing `qeSeq.extract()` to ripple both V1 and A1 simultaneously, preserving video-audio lip sync.

---

## 4. Test Suite Execution & Verification

Running `node tests/run_tests.js` executes all 67 automated test cases:

```
[✓ PASS] R1 Filler Detection (Tier 1) (6/6 passed)
[✓ PASS] R2 Undo/Redo Stack (Tier 1) (6/6 passed)
[✓ PASS] R3 Linked Track Selection (Tier 1) (5/5 passed)
[✓ PASS] R4 Low Confidence Highlighting (Tier 1) (5/5 passed)
[✓ PASS] R5 Incremental Merge (Tier 1) (5/5 passed)
[✓ PASS] Boundary & Corner Cases (Tier 2) (25/25 passed)
[✓ PASS] Cross-Feature Interactions (Tier 3) (10/10 passed)
[✓ PASS] Real-World Scenarios (Tier 4) (5/5 passed)
```

Total suite execution time: **1694ms** with zero failures.
