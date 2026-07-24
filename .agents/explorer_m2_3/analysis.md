# Analysis Report: Linked Track Selection Toggle (R3)

**Author**: Explorer 3  
**Milestone**: Milestone 2 (R3 Linked Track Selection Toggle)  
**Date**: 2026-07-23  
**Target Files**: `index.html`, `js/main.js`, `js/track-selection.js`, `jsx/whisper-api.jsx`, `tests/unit/r3_linked_track_selection.test.js`

---

## 1. Executive Summary

This report provides a detailed analysis of requirement **R3 (Linked Track Selection Toggle)** for the Premiere Pro Whisper Text-Based Editing extension. 

R3 allows video editors to choose between two editing modes during ripple delete operations:
1. **`AUDIO_ONLY` (Default)**: Ripple deletes target audio track A1 only while locking video tracks (V1, V2, etc.) and unselected audio tracks, preventing un-synchronized video displacement.
2. **`LINKED_AUDIO_VIDEO`**: Ripple deletes target both audio track A1 and linked video track V1 (and other targeted tracks), cutting and shifting audio and video clips in sync.

The module `js/track-selection.js` is fully implemented and unit-tested (passing 67/67 node tests). This document details how to complete the integration into `index.html`, `js/main.js`, and ExtendScript (`jsx/whisper-api.jsx`).

---

## 2. Codebase Baseline & Observations

### 2.1 File Map & Current Responsibilities

| File | Current Status / Observation | Needed R3 Changes |
|---|---|---|
| `js/track-selection.js` | Defines `TrackSelectionManager` & `MODES` with UMD wrapper. All 5 methods implemented: `setMode`, `toggleLinkedTracks`, `createTrackPayload`, `formatExtendScriptParams`, `validateTrackPayload`. | Update UMD browser export binding to attach both `TrackSelectionManager` and `MODES` to `root`/`window`. |
| `index.html` | Contains panel tabs, toolbar, settings form. Does **not** currently script-tag `js/track-selection.js` nor include `#toggle-linked-selection` UI control. | 1. Add `<script src="js/track-selection.js"></script>` before `js/main.js`. <br> 2. Add UI element `#toggle-linked-selection` (checkbox/switch) in toolbar or config section. |
| `js/main.js` | Manages CEP app state `State`, UI handlers, and calls ExtendScript `rippleDeleteRangeExt`. Currently passes 4 arguments: `(start, end, padMs, snapMode)`. | 1. Instantiate `TrackSelectionManager` in `State`. <br> 2. Wire `#toggle-linked-selection` event listener & persistence in `localStorage`. <br> 3. Use `formatExtendScriptParams` to pass 5th argument (`trackPayloadJson`) to `rippleDeleteRangeExt`. |
| `jsx/whisper-api.jsx` | ExtendScript API for Premiere Pro. `rippleDeleteRangeExt(startSecStr, endSecStr, paddingMsStr, snapModeStr)` currently accepts 4 arguments. | 1. Update signature to accept 5th parameter `trackPayloadJson`. <br> 2. Parse payload (`includeLinkedVideo`, `audioTracks`, `videoTracks`). <br> 3. Lock unselected tracks (`track.locked = true`) before `extract()` / cut operations, and restore track locking state in a `finally` block. |
| `tests/unit/r3_linked_track_selection.test.js` | Defines 5 Tier 1 unit tests covering defaults, toggle, serialization, payload configuration, and validation. | 100% passing. Serves as specification anchor. |

---

## 3. Detailed Technical Design & Proposed Changes

### 3.1 UI Element in `index.html`

Add the checkbox switch `#toggle-linked-selection` in `index.html`.

**Location**: Main toolbar (`.toolbar-row`) in `panel-transcript` or Config panel (`panel-settings`).

```html
<!-- Proposed addition in index.html inside .toolbar-row -->
<label class="src-mode" title="Mover vídeo e trilhas vinculadas (A1 + V1) durante o ripple delete">
  <input type="checkbox" id="toggle-linked-selection">
  Trilhas vinculadas (A1+V1)
</label>
```

Also add script tag in `index.html`:
```html
<script src="js/CSInterface.js"></script>
<script src="js/track-selection.js"></script>
<script src="js/transcript-core.js"></script>
<script src="js/transcript-ui.js"></script>
<script src="js/main.js"></script>
```

---

### 3.2 UMD Root Export Alignment in `js/track-selection.js`

To ensure `TrackSelectionManager` and `MODES` are cleanly accessible in both Node.js (test runner) and Browser/CEP (window context):

```javascript
// Proposed modification in js/track-selection.js lines 5-11
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    var exports = factory();
    root.TrackSelectionManager = exports.TrackSelectionManager;
    root.MODES = exports.MODES;
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // ...
}));
```

---

### 3.3 State Integration in `js/main.js`

1. **State Object**:
```javascript
var State = {
  // ... existing fields ...
  trackSelectionManager: null
};
```

2. **Initialization**:
```javascript
var TrackMgr = (typeof TrackSelectionManager === 'function') 
  ? TrackSelectionManager 
  : (window.TrackSelectionManager || {}).TrackSelectionManager || TrackSelectionManager;

State.trackSelectionManager = new TrackMgr(MODES ? MODES.AUDIO_ONLY : 'AUDIO_ONLY');
```

3. **Event Listener & LocalStorage Persistence**:
```javascript
function saveCaptionOpts() {
  try {
    // ... existing save calls ...
    if (State.trackSelectionManager) {
      localStorage.setItem('whisper_linked_selection', State.trackSelectionManager.mode);
    }
  } catch (e) {}
}

function loadCaptionOpts() {
  try {
    // ... existing load calls ...
    var savedMode = localStorage.getItem('whisper_linked_selection');
    if (savedMode && State.trackSelectionManager) {
      State.trackSelectionManager.setMode(savedMode);
      var toggleEl = document.getElementById('toggle-linked-selection');
      if (toggleEl) {
        toggleEl.checked = (savedMode === (MODES ? MODES.LINKED_AUDIO_VIDEO : 'LINKED_AUDIO_VIDEO'));
      }
    }
  } catch (e) {}
}

var toggleEl = document.getElementById('toggle-linked-selection');
if (toggleEl) {
  toggleEl.addEventListener('change', function () {
    if (State.trackSelectionManager) {
      var newMode = toggleEl.checked ? MODES.LINKED_AUDIO_VIDEO : MODES.AUDIO_ONLY;
      State.trackSelectionManager.setMode(newMode);
      saveCaptionOpts();
      log('Modo de trilha alterado: ' + State.trackSelectionManager.mode);
    }
  });
}
```

4. **Formatting ExtendScript Parameters in `rippleDeleteRanges`**:
In `rippleDeleteRanges(ranges, label)` in `js/main.js`:

```javascript
// Replace direct evalExt call with TrackSelectionManager parameter formatting:
var formatted = State.trackSelectionManager.formatExtendScriptParams(
  rg.start,
  rg.end,
  padMs,
  snapMode
);

return evalExt(
  buildEvalCall(formatted.functionName, formatted.args),
  90000
);
```

`formatted.args` produces `[s, e, p, snap, payloadJson]` where `payloadJson` contains:
```json
{
  "mode": "LINKED_AUDIO_VIDEO",
  "audioTracks": [1],
  "videoTracks": [1],
  "includeLinkedVideo": true,
  "targetTrackNames": ["A1", "V1"]
}
```

---

### 3.4 ExtendScript Track Locking in `jsx/whisper-api.jsx`

In `jsx/whisper-api.jsx`:

1. **Update `rippleDeleteRangeExt` Signature & Payload Parsing**:
```javascript
function rippleDeleteRangeExt(startSecStr, endSecStr, paddingMsStr, snapModeStr, trackPayloadJson) {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        var trackPayload = null;
        if (trackPayloadJson) {
            try {
                trackPayload = (typeof trackPayloadJson === 'string') 
                    ? JSON.parse(trackPayloadJson) 
                    : trackPayloadJson;
            } catch (eP) {
                logExt('Payload parse warning: ' + eP.message);
            }
        }

        var includeLinkedVideo = trackPayload ? !!trackPayload.includeLinkedVideo : false;
        var targetAudioTracks = (trackPayload && Array.isArray(trackPayload.audioTracks)) ? trackPayload.audioTracks : [1];
        var targetVideoTracks = (trackPayload && Array.isArray(trackPayload.videoTracks)) ? trackPayload.videoTracks : (includeLinkedVideo ? [1] : []);

        // Save original track lock states
        var originalVideoLocks = [];
        for (var v = 0; v < seq.videoTracks.numTracks; v++) {
            originalVideoLocks.push(seq.videoTracks[v].locked);
        }
        var originalAudioLocks = [];
        for (var a = 0; a < seq.audioTracks.numTracks; a++) {
            originalAudioLocks.push(seq.audioTracks[a].locked);
        }

        // Apply track locking according to mode
        try {
            // Lock unselected video tracks
            for (var vIdx = 0; vIdx < seq.videoTracks.numTracks; vIdx++) {
                var trackNum = vIdx + 1; // 1-indexed
                var shouldBeUnlocked = includeLinkedVideo && (targetVideoTracks.indexOf(trackNum) >= 0);
                seq.videoTracks[vIdx].locked = !shouldBeUnlocked;
            }

            // Lock unselected audio tracks
            for (var aIdx = 0; aIdx < seq.audioTracks.numTracks; aIdx++) {
                var aTrackNum = aIdx + 1;
                var aShouldBeUnlocked = (targetAudioTracks.indexOf(aTrackNum) >= 0);
                seq.audioTracks[aIdx].locked = !aShouldBeUnlocked;
            }

            // --- Execute standard ripple delete (extract / QE razor / DOM remove) ---
            // ... existing extract and razor logic ...
            
        } finally {
            // Always restore original track lock states
            for (var vR = 0; vR < seq.videoTracks.numTracks; vR++) {
                seq.videoTracks[vR].locked = originalVideoLocks[vR];
            }
            for (var aR = 0; aR < seq.audioTracks.numTracks; aR++) {
                seq.audioTracks[aR].locked = originalAudioLocks[aR];
            }
        }
```

---

## 4. Verification Matrix & Test Alignment

| Test File | Test Name / Scope | Expected Behavior | Status |
|---|---|---|---|
| `tests/unit/r3_linked_track_selection.test.js` | Default track mode (`AUDIO_ONLY`) | `mode === 'AUDIO_ONLY'`, `includeLinkedVideo === false`, `targetTrackNames === ['A1']` | PASS |
| `tests/unit/r3_linked_track_selection.test.js` | Mode toggle | Toggles to `LINKED_AUDIO_VIDEO`, `includeLinkedVideo === true`, `targetTrackNames === ['A1', 'V1']` | PASS |
| `tests/unit/r3_linked_track_selection.test.js` | ExtendScript serialization | Produces `rippleDeleteRangeExt` call with 5 args, JSON payload formatted correctly | PASS |
| `tests/unit/r3_linked_track_selection.test.js` | Custom track numbers | Payload correctly builds custom audio/video track lists | PASS |
| `tests/unit/r3_linked_track_selection.test.js` | Payload validation | Rejects null, non-boolean, or invalid types | PASS |
| `tests/tier2_boundary_corner.test.js` | Invalid indices fallback & decimal precision | Handles negative/zero track indices safely; formats timestamps with 3 decimals | PASS |
| `tests/tier3_cross_feature.test.js` | Batch filler delete + Linked Tracks (R1+R3) & Undo (R2+R3) | Formats batch ranges in reverse timestamp order with linked track payloads | PASS |
| `tests/tier4_real_world_scenarios.test.js` | Podcast & Multitrack video workflows | Handles 60s podcast clip and multitrack A1+V1 ripple deletes | PASS |

---

## 5. Conclusion & Action Plan for Implementer

1. Update `js/track-selection.js` UMD export to cleanly attach `TrackSelectionManager` and `MODES` to `root`/`window`.
2. Add `<script src="js/track-selection.js"></script>` and `#toggle-linked-selection` checkbox to `index.html`.
3. Wire `TrackSelectionManager` state, UI listeners, and `formatExtendScriptParams` in `js/main.js`.
4. Update ExtendScript `rippleDeleteRangeExt` in `jsx/whisper-api.jsx` to parse `trackPayloadJson` and apply track locking (`seq.videoTracks[i].locked = ...`) during execution.
5. Run `node tests/run_tests.js` to verify all 67 tests remain 100% passing.
