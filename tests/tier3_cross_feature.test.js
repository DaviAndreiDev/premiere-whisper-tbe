const test = require('node:test');
const assert = require('node:assert/strict');
const FillerDetector = require('../js/filler-detector.js');
const UndoRedoManager = require('../js/undo-redo-manager.js');
const { TrackSelectionManager, MODES } = require('../js/track-selection.js');
const { ConfidenceFilter } = require('../js/confidence-filter.js');
const IncrementalMerge = require('../js/incremental-merge.js');

test('Tier 3 [R1+R2]: Filler deletion with Undo/Redo state restoration', (t) => {
  const undoMgr = new UndoRedoManager();
  const initialDoc = {
    words: [
      { id: 'w1', text: 'então', start: 0.0, end: 0.5, conf: 0.9 },
      { id: 'w2', text: 'éé', start: 0.6, end: 1.0, conf: 0.8 },
      { id: 'w3', text: 'resultado', start: 1.2, end: 1.8, conf: 0.95 }
    ]
  };

  undoMgr.pushState(initialDoc);

  // Detect and delete filler 'éé' [0.6, 1.0] duration 0.4s
  const detected = FillerDetector.detectFillers(initialDoc.words);
  const fillersOnly = detected.filter(d => d.fillerToken === 'éé');
  const ranges = FillerDetector.getBatchRippleDeleteRanges(fillersOnly);
  const updatedWords = FillerDetector.preserveAlignmentAfterRipple(initialDoc.words, ranges[0].start, ranges[0].end);

  const editedDoc = { words: updatedWords };
  assert.equal(editedDoc.words.length, 2);

  // Perform Ctrl+Z Undo
  const restoredDoc = undoMgr.undo(editedDoc);
  assert.equal(restoredDoc.words.length, 3);
  assert.equal(restoredDoc.words[1].text, 'éé');
  assert.equal(restoredDoc.words[1].start, 0.6);
});

test('Tier 3 [R1+R4]: Low-confidence filler word identification', (t) => {
  const filter = new ConfidenceFilter(0.7);
  const words = [
    { id: 'w1', text: 'tipo', start: 0.0, end: 0.5, conf: 0.45 }, // filler & low conf
    { id: 'w2', text: 'tipo', start: 1.0, end: 1.5, conf: 0.92 }, // filler & high conf
    { id: 'w3', text: 'importante', start: 2.0, end: 2.5, conf: 0.50 } // non-filler & low conf
  ];

  const detectedFillers = FillerDetector.detectFillers(words);
  assert.equal(detectedFillers.length, 2);

  // Find fillers that are ALSO low confidence
  const lowConfFillers = detectedFillers.filter(df => filter.isLowConfidence(df.word.conf));
  assert.equal(lowConfFillers.length, 1);
  assert.equal(lowConfFillers[0].word.id, 'w1');
});

test('Tier 3 [R1+R3]: Filler deletion batch payloads with Linked Tracks enabled', (t) => {
  const trackMgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const words = [
    { id: 'w1', text: 'éé', start: 1.0, end: 1.5 },
    { id: 'w2', text: 'né', start: 5.0, end: 5.5 }
  ];

  const fillers = FillerDetector.detectFillers(words);
  const deleteRanges = FillerDetector.getBatchRippleDeleteRanges(fillers);

  assert.equal(deleteRanges.length, 2);
  // Verify 1st range formatted call includes linked track payload and reverse timestamp (5.0 first)
  const formattedCall = trackMgr.formatExtendScriptParams(deleteRanges[0].start, deleteRanges[0].end, 30, 'in');
  assert.equal(formattedCall.args[0], '5.000');
  const payload = JSON.parse(formattedCall.args[4]);
  assert.equal(payload.includeLinkedVideo, true);
  assert.deepEqual(payload.videoTracks, [1]);
});

test('Tier 3 [R2+R4]: Custom confidence threshold Undo/Redo tracking', (t) => {
  const undoMgr = new UndoRedoManager();
  const filter = new ConfidenceFilter(0.7);
  const words = [{ id: 'w1', text: 'análise', conf: 0.75 }];

  // Initial state: threshold 0.7 (w1 is normal)
  undoMgr.pushState({ threshold: filter.threshold });
  assert.equal(filter.isLowConfidence(words[0].conf), false);

  // Change threshold to 0.85 (w1 becomes low conf)
  filter.setCustomThreshold(0.85);
  const currentState = { threshold: filter.threshold };
  assert.equal(filter.isLowConfidence(words[0].conf), true);

  // Undo threshold change
  const restored = undoMgr.undo(currentState);
  filter.setCustomThreshold(restored.threshold);
  assert.equal(filter.threshold, 0.7);
  assert.equal(filter.isLowConfidence(words[0].conf), false);
});

test('Tier 3 [R2+R5]: Incremental segment merge with Undo restoration', (t) => {
  const undoMgr = new UndoRedoManager();
  const baseTranscript = {
    words: [{ id: 'w1', text: 'início', start: 0.0, end: 1.0 }]
  };

  undoMgr.pushState(baseTranscript);

  const newSegments = [{ id: 'w2', text: 'adicionado', start: 2.0, end: 3.0 }];
  const mergedWords = IncrementalMerge.mergeNewSegments(baseTranscript.words, newSegments);
  const updatedDoc = { words: mergedWords };

  assert.equal(updatedDoc.words.length, 2);

  // Perform Undo
  const restored = undoMgr.undo(updatedDoc);
  assert.equal(restored.words.length, 1);
  assert.equal(restored.words[0].id, 'w1');
});

test('Tier 3 [R3+R5]: Incremental gap detection with linked track selection payload', (t) => {
  const trackMgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const existingWords = [{ id: 'w1', start: 0.0, end: 5.0 }];
  const gaps = IncrementalMerge.detectTimelineGaps(10.0, existingWords);

  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].start, 5.0);
  assert.equal(gaps[0].end, 10.0);

  const payload = trackMgr.createTrackPayload();
  assert.equal(payload.includeLinkedVideo, true);
});

test('Tier 3 [R1+R5]: Filler detection on incrementally merged words', (t) => {
  const existingWords = [{ id: 'w1', text: 'bom', start: 0.0, end: 0.5, conf: 0.9 }];
  const newlyTranscribed = [
    { id: 'w2', text: 'éé', start: 1.0, end: 1.4, conf: 0.8 },
    { id: 'w3', text: 'dia', start: 1.5, end: 2.0, conf: 0.95 }
  ];

  const merged = IncrementalMerge.mergeNewSegments(existingWords, newlyTranscribed);
  const detected = FillerDetector.detectFillers(merged);

  assert.equal(detected.length, 2); // 'bom' and 'éé' are Portuguese fillers
  assert.equal(detected[1].fillerToken, 'éé');
});

test('Tier 3 [R2+R3]: Undo track mode settings change', (t) => {
  const undoMgr = new UndoRedoManager();
  const trackMgr = new TrackSelectionManager(MODES.AUDIO_ONLY);

  undoMgr.pushState({ mode: trackMgr.mode });

  trackMgr.setMode(MODES.LINKED_AUDIO_VIDEO);
  assert.equal(trackMgr.mode, MODES.LINKED_AUDIO_VIDEO);

  const restored = undoMgr.undo({ mode: trackMgr.mode });
  trackMgr.setMode(restored.mode);
  assert.equal(trackMgr.mode, MODES.AUDIO_ONLY);
});

test('Tier 3 [R4+R5]: Confidence classification after incremental merge', (t) => {
  const filter = new ConfidenceFilter(0.7);
  const existingWords = [{ id: 'w1', text: 'certo', conf: 0.95 }];
  const newSegments = [{ id: 'w2', text: 'dúvida', conf: 0.45 }];

  const merged = IncrementalMerge.mergeNewSegments(existingWords, newSegments);
  const processed = filter.processWordList(merged);

  assert.equal(processed.length, 2);
  assert.equal(processed[0].isLowConfidence, false);
  assert.equal(processed[1].isLowConfidence, true);
  assert.equal(processed[1].visualClass, 'low-confidence-highlight');
});

test('Tier 3 [R1+R2+R4]: Multi-feature pipeline (Batch delete low-conf fillers with Undo)', (t) => {
  const undoMgr = new UndoRedoManager();
  const filter = new ConfidenceFilter(0.7);
  const doc = {
    words: [
      { id: 'w1', text: 'olá', start: 0.0, end: 0.5, conf: 0.9 },
      { id: 'w2', text: 'éé', start: 0.6, end: 1.0, conf: 0.5 }, // filler AND low conf
      { id: 'w3', text: 'éé', start: 1.1, end: 1.5, conf: 0.9 }, // filler but HIGH conf
      { id: 'w4', text: 'pessoal', start: 1.6, end: 2.0, conf: 0.95 }
    ]
  };

  undoMgr.pushState(doc);

  // 1. Detect fillers
  const fillers = FillerDetector.detectFillers(doc.words);
  // 2. Filter fillers to low confidence only
  const lowConfFillers = fillers.filter(f => filter.isLowConfidence(f.word.conf));
  assert.equal(lowConfFillers.length, 1);
  assert.equal(lowConfFillers[0].word.id, 'w2');

  // 3. Batch delete low confidence filler
  const deleteRanges = FillerDetector.getBatchRippleDeleteRanges(lowConfFillers);
  const updatedWords = FillerDetector.preserveAlignmentAfterRipple(doc.words, deleteRanges[0].start, deleteRanges[0].end);

  const newDoc = { words: updatedWords };
  assert.equal(newDoc.words.length, 3);

  // 4. Undo batch deletion
  const restored = undoMgr.undo(newDoc);
  assert.equal(restored.words.length, 4);
  assert.equal(restored.words[1].id, 'w2');
});
