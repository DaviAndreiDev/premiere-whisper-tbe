# Milestone 2 (R1 Filler Detection UI & Frontend Logic) - Technical Analysis

## Executive Summary
This document details the analysis and implementation blueprint for integrating the `FillerDetector` module (`js/filler-detector.js`) into the Premiere Pro Whisper CEP Panel frontend (`index.html`, `js/main.js`, `js/transcript-ui.js`, and `css/styles.css`).

The `FillerDetector` module provides core logic for Portuguese filler word detection (stripping punctuation and matching against default or custom lists), calculating merged batch ripple delete ranges sorted in **reverse chronological order** (highest start timestamp first), and updating downstream word timestamps after ripple deletes.

All 67 existing test cases in the project test runner (including `tests/unit/r1_filler_detection.test.js`) are currently passing. This report provides exact proposed code changes for the Implementer to integrate full UI button controls (`#btn-detect-fillers`, `#btn-remove-fillers-batch`), visual badge count indicators, word-level CSS highlighting, and batch ripple deletion logic.

---

## 1. Codebase Examination & Architectural Gap Analysis

### 1.1 `js/filler-detector.js`
- **Module Structure**: UMD pattern compatible with Node.js and CEP browser environment.
- **Key Functions**:
  - `DEFAULT_FILLERS`: Array of default Portuguese fillers (`['éé', 'é', 'tipo', 'né', 'hum', 'ah', 'ahn', 'er', 'ãh', 'tipo assim', 'então', 'ou seja', 'sabe', 'tá', 'bom', 'viu']`).
  - `normalizeText(text)`: Lowercases, trims, and strips surrounding punctuation.
  - `isFillerWord(text, customFillers)`: Checks normalized text against filler list.
  - `detectFillers(words, options)`: Returns `[{ word: w, index: i, fillerToken: string }]`.
  - `getBatchRippleDeleteRanges(fillerItems, paddingMs)`: Converts filler items to time ranges with optional padding, merges overlapping/contiguous intervals, and sorts ranges in **descending start time order** (`b.start - a.start`).
  - `preserveAlignmentAfterRipple(words, rangeStart, rangeEnd)`: Realigns downstream word start/end timestamps by subtracting deleted range duration.

### 1.2 `index.html`
- **Current State**:
  - Script imports at lines 188-192:
    ```html
    <script src="js/CSInterface.js"></script>
    <script src="js/transcript-core.js"></script>
    <script src="js/transcript-ui.js"></script>
    <script src="js/main.js"></script>
    ```
    *(Missing `<script src="js/filler-detector.js"></script>` before `js/main.js`)*.
  - Toolbar structure (lines 26-44) currently contains:
    - Row 1: Source mode select (`#audio-mode`), Transcribe button (`#btn-transcrever`), Reload button (`#btn-reload`).
    - Row 2: Search input (`#search-input`), Delete selection button (`#btn-delete`).
    - Meta info: `#tx-meta`.
  - **Gap**: Missing UI controls for Filler Detection (`#btn-detect-fillers`, `#btn-remove-fillers-batch`, and filler count badge `#filler-count-badge`).

### 1.3 `js/transcript-ui.js`
- **Current State**:
  - `render(paragraphs, silences)` renders paragraph blocks containing `.tw` (transcript word) and `.tx-silence` spans.
  - Line 130 constructs word spans:
    ```js
    '<span class="tw" data-id="' + escapeAttr(w.id) + '" data-start="' + w.start + '" data-end="' + w.end + '" title="' + formatTime(w.start) + '">' + escapeHtml(w.text) + '</span> '
    ```
  - **Gap**: `render` does not accept filler detection data or set a `.tw-filler` class on filler word spans.

### 1.4 `css/styles.css`
- **Current State**:
  - Contains styles for `.tw`, `.tw:hover`, `.tw.sel`, `.tw.playhead`, `.tx-silence`, `.tx-highlight-search`.
  - **Gap**: Missing styles for `.tw-filler` (filler word highlight in transcript) and `.badge-filler` (count badge styling).

### 1.5 `js/main.js`
- **Current State**:
  - Holds application state in `State` object (line 11).
  - Handles transcript loading, saving (`saveDocToProject`), timeline polling (`pollTimeline`), and selection ripple deletion (`doRippleDeleteSelection` / `rippleDeleteRanges`).
  - **Gap**: `State` lacks filler state (`detectedFillers`, `fillerWordIds`). No event handlers for `#btn-detect-fillers` or `#btn-remove-fillers-batch`. No call to `FillerDetector.getBatchRippleDeleteRanges`.

---

## 2. Evidence Chain

| Observation | Source File & Line | Meaning / Consequence |
|---|---|---|
| `FillerDetector` UMD root object binding | `js/filler-detector.js:9` | In browser CEP environment, `window.FillerDetector` is globally exposed if script is included. |
| Reverse chronological sort in `getBatchRippleDeleteRanges` | `js/filler-detector.js:102` | `merged.sort((a, b) => b.start - a.start)` ensures timeline ripple deletes start from highest timestamp to lowest timestamp. |
| Script loading in `index.html` | `index.html:188-192` | `filler-detector.js` must be added before `main.js` so `window.FillerDetector` is available when `main.js` executes. |
| Toolbar layout in `index.html` | `index.html:38-41` | Filler detection controls fit cleanly into a third toolbar row or adjacent to `#btn-delete` in search row. |
| DOM word generation in `transcript-ui.js` | `js/transcript-ui.js:130` | Adding a check for `fillerIds.has(w.id)` inside `render()` will automatically add the CSS class `tw-filler`. |
| `rippleDeleteRanges` reverse execution | `js/main.js:662` | `ordered = ranges.slice().sort((a, b) => b.start - a.start)` already handles reverse iteration for JSX call chains. |
| Unit tests pass | `tests/unit/r1_filler_detection.test.js:1-93` | 6/6 unit tests for R1 pass successfully via `node --test`. |

---

## 3. Proposed Code Implementation Blueprint

Below are the exact code modifications required for Milestone 2.

### 3.1 `index.html` Changes

#### 1. Add script import:
```html
  <script src="js/CSInterface.js"></script>
  <script src="js/transcript-core.js"></script>
  <script src="js/filler-detector.js"></script>
  <script src="js/transcript-ui.js"></script>
  <script src="js/main.js"></script>
```

#### 2. Add Filler Detection controls to toolbar:
In `index.html` inside `<div class="toolbar">`, add a dedicated filler control row:
```html
          <div class="toolbar-row filler-row">
            <button id="btn-detect-fillers" class="secondary" title="Detectar vícios de linguagem (éé, tipo, né, etc.)">
              Detectar Vícios <span id="filler-count-badge" class="badge-filler" style="display:none;">0</span>
            </button>
            <button id="btn-remove-fillers-batch" class="danger" disabled title="One-click batch ripple delete de todos os vícios de linguagem">
              Apagar Vícios (Batch)
            </button>
          </div>
```

---

### 3.2 `css/styles.css` Changes

Add CSS rules for filler word visual highlighting and count badge:

```css
/* ===== Filler Word Highlighting (R1) ===== */
.tx-para .tw.tw-filler {
  background: rgba(230, 126, 34, 0.25);
  border-bottom: 1.5px dashed #e67e22;
  color: #f39c12;
}

.tx-para .tw.tw-filler:hover {
  background: rgba(230, 126, 34, 0.4);
}

.tx-para .tw.tw-filler.sel {
  background: rgba(230, 126, 34, 0.65);
  color: #fff;
}

.badge-filler {
  display: inline-block;
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 600;
  border-radius: 10px;
  background: #e67e22;
  color: #ffffff;
  margin-left: 4px;
  vertical-align: middle;
}
```

---

### 3.3 `js/transcript-ui.js` Changes

Update `TranscriptUI.render` signature and DOM generation to support filler word styling:

#### 1. Update `render` function signature:
```js
  function render(paragraphs, silences, fillerIds) {
    if (!root) return;
    silences = (silences || []).slice().sort(function (a, b) { return a.start - b.start; });
    var fillerSet = null;
    if (fillerIds) {
      if (Array.isArray(fillerIds)) fillerSet = new Set(fillerIds);
      else if (fillerIds instanceof Set) fillerSet = fillerIds;
    }
```

#### 2. Update word span generation:
```js
      var isFiller = fillerSet && fillerSet.has(w.id);
      var cls = 'tw' + (isFiller ? ' tw-filler' : '');

      html.push(
        '<span class="' + cls + '" data-id="' + escapeAttr(w.id) + '" data-start="' + w.start +
        '" data-end="' + w.end + '" title="' + formatTime(w.start) + (isFiller ? ' (Vício de linguagem)' : '') + '">' +
        escapeHtml(w.text) + '</span> '
      );
```

---

### 3.4 `js/main.js` Changes

#### 1. Extend `State` object (around line 11):
```js
var State = {
  sequenceName: '',
  isTranscribing: false,
  jsxReady: false,
  logLines: [],
  doc: null,
  lastFingerprint: '',
  lastDuration: 0,
  pollBusy: false,
  internalEdit: false,
  selectedIds: [],
  silences: [],
  transcriptPath: '',
  detectedFillers: [],  // Array of { word, index, fillerToken }
  fillerWordIds: []     // Array of word IDs detected as fillers
};
```

#### 2. Create `runFillerDetection` helper:
```js
function runFillerDetection() {
  if (!State.doc) {
    State.detectedFillers = [];
    State.fillerWordIds = [];
    updateFillerUI();
    return [];
  }
  var words = TranscriptCore.activeWords(State.doc);
  var detected = FillerDetector.detectFillers(words);
  State.detectedFillers = detected;
  State.fillerWordIds = detected.map(function (d) { return d.word.id; });
  updateFillerUI();
  return detected;
}

function updateFillerUI() {
  var count = State.detectedFillers ? State.detectedFillers.length : 0;
  var badge = document.getElementById('filler-count-badge');
  var btnBatch = document.getElementById('btn-remove-fillers-batch');

  if (badge) {
    badge.textContent = count;
    badge.style.display = count > 0 ? 'inline-block' : 'none';
  }
  if (btnBatch) {
    btnBatch.disabled = count === 0;
    btnBatch.textContent = 'Apagar Vícios (' + count + ')';
  }
}
```

#### 3. Update `refreshTranscriptView` (line 401):
```js
function refreshTranscriptView() {
  if (!State.doc) {
    TranscriptUI.render([], []);
    document.getElementById('tx-meta').textContent = 'Sem transcrição carregada';
    updateFillerUI();
    return;
  }
  var words = TranscriptCore.activeWords(State.doc);
  var paras = TranscriptCore.buildParagraphs(words);
  
  // Detect fillers for current words
  runFillerDetection();

  var showInline = true;
  var showEl = document.getElementById('sil-show-inline');
  if (showEl) showInline = !!showEl.checked;

  TranscriptUI.render(paras, showInline ? (State.silences || []) : [], State.fillerWordIds);
  TranscriptUI.renderSilenceList(document.getElementById('silence-list'), State.silences || []);

  var silN = (State.silences && State.silences.length) || 0;
  var filN = State.detectedFillers ? State.detectedFillers.length : 0;
  var meta = words.length + ' palavras · modo ' + (State.doc.mode || '?') +
    (State.doc.model ? ' · ' + State.doc.model : '') +
    (silN ? ' · ' + silN + ' silêncios VU' : '') +
    (filN ? ' · ' + filN + ' vícios detectados' : '') +
    (State.transcriptPath ? ' · ' + State.transcriptPath : '');
  document.getElementById('tx-meta').textContent = meta;
}
```

#### 4. Event listener for `#btn-detect-fillers`:
```js
var btnDetectFillers = document.getElementById('btn-detect-fillers');
if (btnDetectFillers) {
  btnDetectFillers.addEventListener('click', function () {
    if (!State.doc) {
      log('Transcreva ou carregue uma sequência primeiro');
      return;
    }
    var detected = runFillerDetection();
    refreshTranscriptView();
    log('Detecção de vícios: ' + detected.length + ' palavra(s) encontrada(s)');
  });
}
```

#### 5. Event listener for `#btn-remove-fillers-batch`:
```js
var btnRemoveFillersBatch = document.getElementById('btn-remove-fillers-batch');
if (btnRemoveFillersBatch) {
  btnRemoveFillersBatch.addEventListener('click', function () {
    if (!State.detectedFillers || !State.detectedFillers.length) {
      log('Nenhum vício de linguagem detectado');
      return;
    }

    var targets = State.detectedFillers;

    // Optional filtering: If specific words are selected, remove only selected fillers
    var selectedIds = State.selectedIds || [];
    if (selectedIds.length > 0) {
      var selectedSet = new Set(selectedIds);
      var filtered = targets.filter(function (item) {
        return selectedSet.has(item.word.id);
      });
      if (filtered.length > 0) {
        targets = filtered;
      }
    }

    var count = targets.length;
    var confirmMsg = 'Remover ' + count + ' vício(s) de linguagem com ripple delete batch?\n\n' +
      'A sequência no Premiere será cortada do fim para o início para preservar a sincronia.';
    if (!window.confirm(confirmMsg)) return;

    var ranges = FillerDetector.getBatchRippleDeleteRanges(targets, getWordPaddingMs());
    
    // Annotate ranges for ripple delete engine
    ranges.forEach(function (rg) {
      rg.label = 'vício (' + (rg.wordIds ? rg.wordIds.length : 1) + ')';
      rg.paddingMs = getWordPaddingMs();
      rg.kind = 'words';
    });

    rippleDeleteRanges(ranges, 'Batch Vícios (' + count + ')').then(function (acc) {
      if (acc && acc.ok > 0) {
        log('Batch delete de vícios concluído: ' + acc.ok + ' cortes realizados');
      }
      refreshTranscriptView();
    });
  });
}
```

---

## 4. Reverse Chronological Ordering & Batch Ripple Mechanics

1. **Why Reverse Chronological Order is Crucial**:
   When performing ripple delete cuts on a Premiere timeline, deleting a clip at timestamp $T_1$ causes all timeline content after $T_1$ to shift left by the duration of the cut.
   If cuts were performed from left to right (chronological order), every cut would invalidate the absolute timestamps of all subsequent filler words.
   By processing cuts in **reverse chronological order** (highest timestamp first, e.g., $T_{\text{max}} \dots T_1$), cuts near the end of the timeline do not affect the start/end timestamps of earlier clips.

2. **Verification in `getBatchRippleDeleteRanges`**:
   `FillerDetector.getBatchRippleDeleteRanges` executes:
   ```js
   merged.sort(function (a, b) { return b.start - a.start; });
   ```
   Furthermore, `rippleDeleteRanges` in `js/main.js` guarantees sorting in descending start order (`b.start - a.start`).

3. **Alignment Updates via `preserveAlignmentAfterRipple`**:
   After each ripple delete operation, `applyLocalAfterRipple` in `js/main.js` calls `TranscriptCore.applyRippleToDoc` (which invokes `FillerDetector.preserveAlignmentAfterRipple` under the hood) to keep internal transcript timestamps synchronized with the Premiere timeline.

---

## 5. Verification Method

To verify the integration:
1. **Unit & Integration Suite Verification**:
   Execute from project root:
   ```bash
   node tests/run_tests.js
   ```
   Verify all 67 tests pass cleanly, specifically:
   - `R1 Filler Detection (Tier 1) (6/6 passed)`
   - `Boundary & Corner Cases (Tier 2)`
   - `Cross-Feature Interactions (Tier 3)`
   - `Real-World Scenarios (Tier 4)`

2. **UI & CEP Functional Inspection**:
   - Open panel in Premiere Pro CEP environment.
   - Load or transcribe a sequence.
   - Verify `#btn-detect-fillers` shows count badge (e.g. `4 vícios`).
   - Verify filler words in `transcript-view` render with visual highlighting (`.tw-filler`).
   - Click `#btn-remove-fillers-batch` and verify prompt and reverse chronological execution in log output.
