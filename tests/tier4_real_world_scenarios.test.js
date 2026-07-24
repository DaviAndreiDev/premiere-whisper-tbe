const test = require('node:test');
const assert = require('node:assert/strict');
const FillerDetector = require('../js/filler-detector.js');
const UndoRedoManager = require('../js/undo-redo-manager.js');
const { TrackSelectionManager, MODES } = require('../js/track-selection.js');
const { ConfidenceFilter } = require('../js/confidence-filter.js');
const IncrementalMerge = require('../js/incremental-merge.js');

test('Tier 4 Scenario 1: Complete Podcast Episode Editing Session', (t) => {
  const undoMgr = new UndoRedoManager();
  const trackMgr = new TrackSelectionManager(MODES.AUDIO_ONLY);

  // 1. Initial transcript state (60s podcast clip with 7 words)
  const initialDoc = {
    sequenceName: 'Podcast_Ep12',
    words: [
      { id: 'w1', text: 'Bem-vindos', start: 0.0, end: 0.8, conf: 0.98 },
      { id: 'w2', text: 'éé', start: 0.9, end: 1.3, conf: 0.60 }, // filler & low conf
      { id: 'w3', text: 'ao', start: 1.4, end: 1.6, conf: 0.95 },
      { id: 'w4', text: 'nosso', start: 1.7, end: 2.0, conf: 0.92 },
      { id: 'w5', text: 'tipo', start: 2.1, end: 2.5, conf: 0.85 }, // filler
      { id: 'w6', text: 'podcast', start: 2.6, end: 3.2, conf: 0.99 },
      { id: 'w7', text: 'né?', start: 3.3, end: 3.6, conf: 0.70 } // filler
    ]
  };

  undoMgr.pushState(initialDoc);

  // 2. Identify fillers
  const fillers = FillerDetector.detectFillers(initialDoc.words);
  assert.equal(fillers.length, 3); // éé, tipo, né

  // 3. Batch delete all fillers
  const deleteRanges = FillerDetector.getBatchRippleDeleteRanges(fillers);
  assert.equal(deleteRanges.length, 3);
  assert.ok(deleteRanges[0].start > deleteRanges[1].start);
  assert.ok(deleteRanges[1].start > deleteRanges[2].start);

  let currentWords = initialDoc.words.slice();
  deleteRanges.forEach(rg => {
    currentWords = FillerDetector.preserveAlignmentAfterRipple(currentWords, rg.start, rg.end);
  });

  const editedDoc = { ...initialDoc, words: currentWords };
  assert.equal(editedDoc.words.length, 4); // Only non-fillers remain

  // 4. Editor realizes they want to revert batch delete -> Press Ctrl+Z
  const restoredDoc = undoMgr.undo(editedDoc);
  assert.equal(restoredDoc.words.length, 7);

  // 5. Toggle linked tracks to A1+V1 for final edit
  trackMgr.toggleLinkedTracks();
  const payload = trackMgr.createTrackPayload();
  assert.equal(payload.includeLinkedVideo, true);
  assert.deepEqual(payload.targetTrackNames, ['A1', 'V1']);
});

test('Tier 4 Scenario 2: Multitrack Video Editing Workflow (A1 + V1 Linked Ripple Delete)', (t) => {
  const trackMgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const words = [
    { id: 'w1', text: 'Hoje', start: 0.0, end: 0.5 },
    { id: 'w2', text: 'éé', start: 0.6, end: 1.0 }, // filler at 0.6s
    { id: 'w3', text: 'vamos', start: 1.1, end: 1.5 },
    { id: 'w4', text: 'hum', start: 10.0, end: 10.5 }, // filler at 10.0s
    { id: 'w5', text: 'apresentar', start: 10.6, end: 11.2 }
  ];

  const fillers = FillerDetector.detectFillers(words);
  const ranges = FillerDetector.getBatchRippleDeleteRanges(fillers);

  assert.equal(ranges.length, 2);
  assert.equal(ranges[0].originalStart, 10.0);
  assert.equal(ranges[1].originalStart, 0.6);

  const call1 = trackMgr.formatExtendScriptParams(ranges[0].start, ranges[0].end, 30, 'in');
  assert.equal(call1.args[0], '10.000');
  const payload1 = JSON.parse(call1.args[4]);
  assert.equal(payload1.includeLinkedVideo, true);
  assert.deepEqual(payload1.videoTracks, [1]);
});

test('Tier 4 Scenario 3: Incremental Partial Sequence Re-Transcription Workflow', (t) => {
  const undoMgr = new UndoRedoManager();

  const initialSequenceDuration = 15.0;
  const initialDoc = {
    words: [
      { id: 'w1', text: 'Introdução', start: 0.5, end: 1.5 },
      { id: 'w2', text: 'inicial', start: 1.6, end: 2.2 }
    ]
  };

  undoMgr.pushState(initialDoc);

  // Gap detection identifies 2 missing time spans: 0.0->0.5s and 2.2->15.0s
  const gaps = IncrementalMerge.detectTimelineGaps(initialSequenceDuration, initialDoc.words, { minGapSec: 0.5 });
  assert.equal(gaps.length, 2);
  assert.equal(gaps[0].start, 0.0);
  assert.equal(gaps[0].end, 0.5);
  assert.equal(gaps[1].start, 2.2);
  assert.equal(gaps[1].end, 15.0);

  // New segment transcribed for main gap
  const newTranscribedSegment = [
    { id: 'w3', text: 'continuação', start: 5.0, end: 6.0 },
    { id: 'w4', text: 'final', start: 14.0, end: 14.8 }
  ];

  const mergedWords = IncrementalMerge.mergeNewSegments(initialDoc.words, newTranscribedSegment);
  const mergedDoc = { ...initialDoc, words: mergedWords };

  assert.equal(mergedDoc.words.length, 4);
  assert.equal(mergedDoc.words[0].id, 'w1');
  assert.equal(mergedDoc.words[2].id, 'w3');

  // Verify timestamps remain strictly ascending
  for (let i = 0; i < mergedDoc.words.length - 1; i++) {
    assert.ok(mergedDoc.words[i].start < mergedDoc.words[i + 1].start);
  }
});

test('Tier 4 Scenario 4: High-Noise Transcript Review & Custom Confidence Calibration', (t) => {
  const undoMgr = new UndoRedoManager();
  const filter = new ConfidenceFilter(0.7);

  const initialDoc = {
    words: [
      { id: 'w1', text: 'áudio', start: 0.0, end: 0.5, conf: 0.85 },
      { id: 'w2', text: 'com', start: 0.6, end: 0.8, conf: 0.65 },
      { id: 'w3', text: 'ruído', start: 0.9, end: 1.4, conf: 0.40 }, // severely distorted
      { id: 'w4', text: 'fundo', start: 1.5, end: 2.0, conf: 0.58 }
    ]
  };

  undoMgr.pushState(initialDoc);

  let flagged = filter.filterLowConfidenceWords(initialDoc.words);
  assert.equal(flagged.length, 3);

  // Tighten threshold to 0.50
  filter.setCustomThreshold(0.50);
  flagged = filter.filterLowConfidenceWords(initialDoc.words);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].id, 'w3');

  // Record state before text override
  undoMgr.pushState(initialDoc);

  // Editor manually corrects text for w3
  const editedWords = initialDoc.words.map(w => w.id === 'w3' ? { ...w, text: 'chiado' } : w);
  const editedDoc = { ...initialDoc, words: editedWords };
  assert.equal(editedDoc.words[2].text, 'chiado');

  // Undo manual text correction
  const restoredDoc = undoMgr.undo(editedDoc);
  assert.equal(restoredDoc.words[2].text, 'ruído');
});

test('Tier 4 Scenario 5: Batch Editing Stress Test on 50-Word Complex Timeline', (t) => {
  const undoMgr = new UndoRedoManager();

  const fillersList = ['éé', 'tipo', 'né', 'hum', 'ah'];
  const words = [];
  for (let i = 0; i < 50; i++) {
    const isFiller = (i % 7 === 0);
    const fillerText = fillersList[i % fillersList.length];
    words.push({
      id: `w_${i}`,
      text: isFiller ? fillerText : `palavra_${i}`,
      start: i * 0.5,
      end: i * 0.5 + 0.4,
      conf: isFiller ? 0.6 : (0.7 + (i % 3) * 0.1)
    });
  }

  const initialDoc = { words: words };
  undoMgr.pushState(initialDoc);

  const detectedFillers = FillerDetector.detectFillers(initialDoc.words);
  assert.ok(detectedFillers.length > 5);

  const ranges = FillerDetector.getBatchRippleDeleteRanges(detectedFillers);
  assert.ok(ranges.length > 0);

  for (let i = 0; i < ranges.length - 1; i++) {
    assert.ok(ranges[i].start > ranges[i + 1].start);
  }

  let currentWords = initialDoc.words.slice();
  ranges.forEach(rg => {
    currentWords = FillerDetector.preserveAlignmentAfterRipple(currentWords, rg.start, rg.end);
  });

  const editedDoc = { ...initialDoc, words: currentWords };

  // Verify no fillers remain in updated transcript
  const remainingFillers = FillerDetector.detectFillers(editedDoc.words);
  assert.equal(remainingFillers.length, 0);

  // Undo batch delete operation
  const restored = undoMgr.undo(editedDoc);
  assert.equal(restored.words.length, 50);
});
