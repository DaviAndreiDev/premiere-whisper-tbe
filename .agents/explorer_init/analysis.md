# Phase 2 Codebase Analysis & Architectural Specification

**Project**: `extensao_premiere_whisper`  
**Working Directory**: `c:\Users\PC TRABALHO\Documents\Projetos\youtube\extensao_premiere_whisper\.agents\explorer_init\`  
**Date**: 2026-07-23  

---

## 1. Codebase Architecture & File Mapping

The `extensao_premiere_whisper` project is an Adobe CEP (Common Extensibility Platform) panel extension for Adobe Premiere Pro (v15.0+). It enables Text-Based Editing (TBE), automated speech-to-text transcription via a local `faster-whisper` Python engine, RMS-based silence detection, and automated ripple-delete sequence editing.

### 1.1 Key Architecture Layers

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       Adobe Premiere Pro CEP Panel                          │
│                                                                             │
│   ┌───────────────────────────┐         ┌───────────────────────────────┐   │
│   │   HTML / CSS UI           │         │   JavaScript Client           │   │
│   │   - index.html            │ ◄─────► │   - js/main.js                │   │
│   │   - css/styles.css        │         │   - js/transcript-core.js     │   │
│   └───────────────────────────┘         │   - js/transcript-ui.js       │   │
│                                         └──────────────┬────────────────┘   │
└────────────────────────────────────────────────────────┼────────────────────┘
                                                         │ Node child_process / csInterface.evalScript
                                                         ▼
            ┌────────────────────────────────────────────┴───────────────────────────┐
            │                                                                        │
            ▼                                                                        ▼
┌──────────────────────────────┐                         ┌──────────────────────────────────────┐
│  Python Backend CLI          │                         │ ExtendScript (JSX) Host Layer        │
│  (C:\AutoCaptions\)          │                         │ (jsx/whisper-api.jsx)                │
│  - whisper_transcribe.py     │                         │ - Sequence inspection                │
│  - detect_silences.py        │                         │ - Audio mix export (WAV 16kHz)       │
│  Outputs:                    │                         │ - Playhead & Fingerprint polling     │
│   • whisper_words.json       │                         │ - Ripple Delete (QE extract / razor) │
│   • whisper_captions.srt     │                         │ - SRT Caption Track import           │
└──────────────────────────────┘                         └──────────────────────────────────────┘
```

### 1.2 File-by-File Inventory

| File Path | Role & Responsibilities |
|---|---|
| `CSXS/manifest.xml` | CEP extension manifest. Defines Extension ID `com.whisper.captions.panel`, entry point `./index.html`, host script `./jsx/whisper-api.jsx`, target Adobe Premiere Pro `[15.0, 99.9]`, and enables Node.js (`--enable-nodejs`, `--mixed-context`). |
| `index.html` | Root panel markup with tabbed navigation: **Transcrição** (audio source selector, transcribe button, search bar, Delete selection button, paragraph text view), **Silêncios** (VU/RMS amplitude threshold controls), **Config** (Whisper model, language, SRT chunk settings, padding controls), and **Log** (system log console). |
| `js/CSInterface.js` | Official Adobe CEP SDK bridge for JS-to-ExtendScript communication. |
| `js/main.js` | Primary JS controller. Orchestrates Node.js `child_process.spawn` for Python, handles `csInterface.evalScript` wrappers (`evalExt`), stores global application `State`, handles persistence (`saveDocToProject` / `loadDocFromProject`), polling (`checkSequence`, `pollTimeline`), and UI event routing. |
| `js/transcript-core.js` | Core transcript domain model module (`TranscriptCore`). Handles document loading/saving, word activation, paragraph grouping, selection time range calculation with neighbor clamping, ripple math (`applyRippleToDoc`, `applyRippleToSilences`), and SRT generation. |
| `js/transcript-ui.js` | DOM renderer module (`TranscriptUI`). Interleaves words and silence badges (`⏸`), handles word selection (click, shift-click), playhead word highlighting, inline text editing (`window.prompt`), search highlighting, and silence list rendering. |
| `jsx/whisper-api.jsx` | ExtendScript backend executing inside Premiere Pro's JSX engine. Inspects active sequences, exports audio mix via Adobe presets (`WAV_Mono_16bit_16kHz.epr`), gets/sets playhead position, calculates timeline fingerprint, performs ripple delete via `tryExtractInOut` (In/Out points + `qeSeq.extract()`) and `qeRazorAllAtTimecode`, and imports SRT into Premiere sequence. |
| `install.ps1` | PowerShell deployment script. Enables CEP `PlayerDebugMode` in Windows Registry (`HKCU:\Software\Adobe\CSXS.9..14`), copies project files to `%APPDATA%\Adobe\CEP\extensions\com.whisper.captions`. |
| `C:\AutoCaptions\whisper_transcribe.py` | Python CLI wrapping `faster-whisper`. Transcribes audio, extracts word-level timestamps, formats captions according to character/word/duration constraints, writes `whisper_words.json` and `whisper_captions.srt`. |
| `C:\AutoCaptions\detect_silences.py` | Python CLI for amplitude silence detection. Reads 16-bit PCM WAV, computes RMS frame energy in dBFS, identifies quiet regions below threshold (`--threshold_db`), merges close gaps, and outputs `whisper_silences.json`. |

---

## 2. Data Models and Workflow Analysis

### 2.1 Transcript Words Data Model

The project stores the transcript in a JSON document saved under `<ProjectDir>/WhisperTranscript/<SequenceName>.json`.

#### Data Schema:
```json
{
  "version": 1,
  "mode": "sequence_mix",
  "sequenceName": "Entrevista_V1",
  "language": "pt",
  "model": "small",
  "createdAt": "2026-07-23T20:00:00.000Z",
  "audioPath": "C:\\Users\\...\\AppData\\Local\\Temp\\premiere_whisper_12345.wav",
  "srtPath": "C:\\Users\\...\\AppData\\Local\\Temp\\whisper_captions.srt",
  "words": [
    { "id": "w0001", "text": "Olá", "start": 0.12, "end": 0.45, "conf": 0.95 },
    { "id": "w0002", "text": "pessoal", "start": 0.48, "end": 0.89, "conf": 0.62 }
  ],
  "edits": {
    "deletedWordIds": [],
    "textOverrides": {
      "w0002": "amigos"
    }
  },
  "silences": [
    { "id": "sil_vu_0001", "start": 1.20, "end": 2.50, "duration": 1.30, "source": "vu_rms" }
  ]
}
```

#### Key Observations on Words Representation:
1. **Word Schema**: `{ id: string, text: string, start: number, end: number, conf: number|null }`.
2. **Confidence Scores**:
   - `TranscriptCore.loadFromWordsJson` (lines 48 of `js/transcript-core.js`) already checks `w.conf != null ? Number(w.conf) : null`.
   - **Crucial Finding**: `C:\AutoCaptions\whisper_transcribe.py` (lines 82-89) currently outputs `id`, `text`, `start`, `end` into `whisper_words.json`, but does **not** include `probability` from `faster_whisper.Word`. Modifying `collect_words` in Python to capture `getattr(w, "probability", None)` and saving `"conf": round(float(w["probability"]), 3)` will immediately populate confidence scores into `State.doc`.
3. **Active Words Projection**:
   - `TranscriptCore.activeWords(doc)` filters out any word whose `id` exists in `edits.deletedWordIds` and replaces `text` with `edits.textOverrides[id]` if present.

### 2.2 CEP Frontend <-> ExtendScript Communication

- Communication occurs via `csInterface.evalScript(scriptString, callback)`.
- Helper function `evalExt(script, timeoutMs)` in `js/main.js` returns a Promise and parses JSON output.
- Function calls are constructed using `buildEvalCall(fnName, args)` which converts all arguments to strings using `JSON.stringify`.
- ExtendScript functions return formatted JSON strings using `jsonOk(obj)` or `jsonErr(msg)`.

### 2.3 Timeline Cutting & Ripple Delete in ExtendScript

When words or silences are deleted from the panel:

```
[JS Panel] 
  1. User selects words/silences -> resolveSelectedRanges()
  2. Range time calculation -> TranscriptCore.selectionRange(words, selectedIds, paddingMs)
  3. ranges sorted descending (FIM -> INÍCIO)
  4. Calls evalExt('rippleDeleteRangeExt', [start, end, padMs, snapMode])
        │
        ▼
[ExtendScript Host (jsx/whisper-api.jsx)]
  1. Converts seconds to frame-snapped boundaries (inward snap for speech, normal for silences)
  2. Converts seconds to timecode "HH:MM:SS:FF" at sequence FPS
  3. Method 1 (Primary): tryExtractInOut()
     - seq.setInPoint(cutStart), seq.setOutPoint(cutEnd)
     - qeSeq.extract() -> extracts in/out range across linked unlocked tracks and ripples timeline
  4. Method 2 (Fallback): qeRazorAllAtTimecode(tc0) + qeRazorAllAtTimecode(tc1)
     - qeRemoveItemsInRange(cutStart, cutEnd)
     - domRemoveItemsInRange(cutStart, cutEnd)
  5. Returns { success, removed, cutStart, cutEnd, durBefore, durAfter }
        │
        ▼
[JS Panel Updates]
  1. applyLocalAfterRipple(cs, ce):
     - TranscriptCore.applyRippleToDoc -> removes cut words & shifts remaining word timestamps by (cutEnd - cutStart)
     - TranscriptCore.applyRippleToSilences -> updates silence timestamps
  2. saveDocToProject() -> updates JSON file on disk
  3. UI refreshed
```

---

## 3. Phase 2 Architectural & Technical Specifications

### 3.1 R1: Filler Detection & Batch Removal

#### Portuguese Filler Words Dictionary:
Primary target fillers in Portuguese spoken language:
- **Vocalizations / Hesitations**: `"é"`, `"éé"`, `"ãh"`, `"ããh"`, `"eh"`, `"ehn"`, `"hum"`, `"humm"`, `"ah"`, `"ahh"`
- **Discourse Markers**: `"né"`, `"tipo"`, `"tipo assim"`, `"então"`, `"ou seja"`, `"daí"`, `"mermão"`, `"sabe"`

#### Detection Algorithm:
1. Strip punctuation using regex: `cleanText = word.text.toLowerCase().replace(/[.,!?…:;"]/g, '').trim()`.
2. Compare `cleanText` against single-word filler set and multi-word sequence matchers (e.g. `"tipo"` followed by `"assim"`).
3. Identify contiguous filler groups (e.g. "éé, tipo assim") and merge their time intervals: `[start: groupFirst.start, end: groupLast.end]`.

#### Safe Batch Removal Protocol:
1. Generate array of filler ranges: `[{ start, end, label: "vício 'tipo'", wordIds: [...] }]`.
2. Sort array **descending by start time** (`b.start - a.start`).
3. Display detection summary in UI with checkbox list allowing user review.
4. Execute sequential `rippleDeleteRangeExt` calls in reverse order. This guarantees that cuts made at the end of the timeline do not change the timecode positions of earlier fillers upstream.

### 3.2 R2: Undo/Redo Stack Architecture

#### Stack Data Model:
```js
var UndoRedoManager = {
  undoStack: [], // Array of State snapshots
  redoStack: [],
  maxStackSize: 50,

  pushState: function (description) {
    if (!State.doc) return;
    this.undoStack.push({
      description: description,
      doc: TranscriptCore.cloneDoc(State.doc),
      silences: JSON.parse(JSON.stringify(State.silences || []))
    });
    if (this.undoStack.length > this.maxStackSize) this.undoStack.shift();
    this.redoStack = []; // Clear redo on new action
  }
};
```

#### Keybindings Listener:
- Listen on `#transcript-view` and top-level panel `window.addEventListener('keydown', function(ev) ...)`:
  - `Ctrl+Z` / `Cmd+Z`: Trigger `undo()`.
  - `Ctrl+Y` / `Ctrl+Shift+Z` / `Cmd+Shift+Z`: Trigger `redo()`.

#### Timeline Synchronization Strategy:
- When an Undo/Redo action only affects text edits, JS updates `State.doc` and re-renders UI instantly.
- When an Undo/Redo action involves timeline cuts:
  - JS restores the saved document state (`doc` & `silences`).
  - Option A: Execute Premiere Pro native Undo command via ExtendScript: `csInterface.evalScript('app.executeCommand(app.findCmdIndex("Edit:Undo"))')`.
  - Option B: Compare current sequence fingerprint with restored state fingerprint; if mismatched, notify user or trigger resynchronization.

### 3.3 R3: Linked Track Selection Control

#### ExtendScript Track Querying:
In Premiere Pro ExtendScript:
- Audio track status: `seq.audioTracks[i].isTargeted()`, `seq.audioTracks[i].isLocked()`.
- Video track status: `seq.videoTracks[i].isTargeted()`, `seq.videoTracks[i].isLocked()`.

#### Linked Track Selection Modes:
1. **All Linked Tracks Mode (Default)**:
   - `qeSeq.extract()` operates on all unlocked tracks.
   - Ripple delete cuts across A1 (voice), V1 (main video), V2 (B-roll), A2 (music/SFX).
2. **Targeted Track Only Mode (e.g. Voice A1 only)**:
   - ExtendScript temporarily locks non-targeted video/audio tracks before calling `qeSeq.extract()` or filtering in `qeRazorAllAtTimecode`.
   - Restores original lock states after cut completion.

#### UI Integration:
- Add a track selector dropdown in the Toolbar:
  - `[x] Ripple Delete: Todas as trilhas vinculadas (V1 + A1 + B-roll)`
  - `[ ] Ripple Delete: Apenas trilha de áudio ativa (A1)`

### 3.4 R4: Low Confidence Word Highlighting

#### Python & Backend Enhancement:
- In `C:\AutoCaptions\whisper_transcribe.py`:
  - `faster_whisper` provides `probability` (float `0.0` - `1.0`) on each `Word` object.
  - Update `collect_words` to capture `"conf": round(float(getattr(w, "probability", 1.0)), 3)`.
  - Save `conf` field in `whisper_words.json`.

#### UI & CSS Rendering:
- In `js/transcript-ui.js`:
  - Read `w.conf`. If `w.conf !== null && w.conf < confidenceThreshold` (default threshold: `0.70`):
    - Add CSS class `.low-conf` to `.tw` element.
    - Set title attribute: `title="Baixa confiança: 54% | Click para editar"`.

#### CSS Rule (`css/styles.css`):
```css
.tx-para .tw.low-conf {
  border-bottom: 2px dashed #ff9800;
  background: rgba(255, 152, 0, 0.18);
  color: #ffe0b2;
}
.tx-para .tw.low-conf:hover {
  background: rgba(255, 152, 0, 0.35);
}
```

#### Panel Controls:
- Add a slider/number input in **Config** tab: "Limiar de Confiança (%)" (Default: 70%).
- Add navigation buttons in toolbar: `◄ Anterior` / `Próxima palavra incerta (3) ►`.

### 3.5 R5: Incremental Transcription (Gap Detection)

#### Workflow:
1. **Sequence Manifest Snapshot**:
   - `diagnosticarTimecodeExt()` retrieves array of all audio clips on timeline (`[{ name, startSec, endSec, inPointSec, outPointSec, mediaPath }]`).
2. **Gap Detection Algorithm**:
   - Compare current timeline clips against stored `doc` clip manifest.
   - Detect new clips or extended regions that do not have word coverage in `State.doc.words`.
   - Generate time intervals `[gapStart, gapEnd]` requiring transcription.
3. **Partial Export & Splicing**:
   - Set sequence In/Out points to `[gapStart, gapEnd]` in ExtendScript.
   - Export audio slice via `exportSequenceAsWav`.
   - Run Python Whisper on slice.
   - Offset timestamps of newly transcribed words by `+gapStart`.
   - Insert new words into `State.doc.words` at correct chronological position.

---

## 4. Test Runner & Verification Setup

### 4.1 Current Test Infrastructure Status
- Currently, the repo contains **no automated test files** (no `package.json`, no `pytest` configuration, no test framework installed).
- Node.js runtime is enabled inside CEP environment (`--enable-nodejs`).
- Local Python environment: `C:\Users\PC TRABALHO\AppData\Local\Python\pythoncore-3.14-64\python.exe`.

### 4.2 Recommended Verification Setup

#### 1. Automated JavaScript Core Tests (`tests/test_transcript_core.js`):
- Use Node.js built-in runner (`node --test` in Node 18+ / Node 20+) to execute unit tests without external npm dependencies.
- Test target functions in `js/transcript-core.js`:
  - `loadFromWordsJson()` parsing and confidence score inclusion.
  - `activeWords()` deletion filtering and text override application.
  - `selectionRange()` boundary calculation, padding addition, and neighbor 5ms clamp.
  - `applyRippleToDoc()` timestamp shifting math.
  - Portuguese Filler detection regex and range grouping logic.
  - Undo/Redo stack push, pop, and state clone accuracy.

#### 2. Automated Python Tests (`tests/test_python_backend.py`):
- Use Python `unittest` or `pytest` to test `C:\AutoCaptions\whisper_transcribe.py` and `detect_silences.py`:
  - `collect_words()` probability score capture.
  - `write_words_json()` output schema validation.
  - `split_cues()` caption chunking logic.
  - `detect_silences()` RMS energy calculation.

#### 3. ExtendScript Mock & Syntax Validation:
- Use `node` to run a syntax checker / linter on `jsx/whisper-api.jsx` to verify ES3 compatibility (no `let`/`const`, no template literals, no arrow functions).

---

## 5. Summary & Next Steps Roadmap

| Phase 2 Feature | Affected Files | Key Implementation Action |
|---|---|---|
| **R1: Filler Detection** | `js/transcript-core.js`, `js/transcript-ui.js`, `js/main.js`, `index.html` | Add filler dictionary, regex matcher, range grouping, and batch bottom-up ripple execution UI. |
| **R2: Undo/Redo Stack** | `js/transcript-core.js`, `js/main.js` | Implement `UndoRedoManager`, snapshot state before operations, handle `Ctrl+Z` / `Ctrl+Y` keydown events. |
| **R3: Linked Track Selection** | `jsx/whisper-api.jsx`, `js/main.js`, `index.html` | Add track target query in JSX, track lock/unlock toggle during ripple, UI track selection dropdown. |
| **R4: Low Confidence Highlight** | `C:\AutoCaptions\whisper_transcribe.py`, `js/transcript-core.js`, `js/transcript-ui.js`, `css/styles.css` | Capture `Word.probability` in Python script, render `.low-conf` class in UI, add threshold slider in Config. |
| **R5: Incremental Transcription** | `jsx/whisper-api.jsx`, `js/main.js`, `js/transcript-core.js` | Compare sequence clip manifest, detect untranscribed gap intervals, partial audio slice transcribe & splice. |
| **Test Runner Setup** | `tests/test_transcript_core.js`, `tests/test_python_backend.py` | Create Node `--test` suite for core JS domain logic and Python `unittest` for backend CLI tools. |
