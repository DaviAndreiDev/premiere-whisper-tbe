const test = require('node:test');
const assert = require('node:assert/strict');
const FillerDetector = require('../js/filler-detector.js');
const UndoRedoManager = require('../js/undo-redo-manager.js');
const { TrackSelectionManager, MODES } = require('../js/track-selection.js');
const { ConfidenceFilter } = require('../js/confidence-filter.js');
const IncrementalMerge = require('../js/incremental-merge.js');

// ============================================================
// R1 Boundary & Corner Cases (5 tests)
// ============================================================

test('R1 Tier 2: Filler word with heavy surrounding punctuation and symbols', (t) => {
  assert.equal(FillerDetector.isFillerWord('!!!éé???'), true);
  assert.equal(FillerDetector.isFillerWord(' (tipo) '), true);
  assert.equal(FillerDetector.isFillerWord('«né»'), true);
  assert.equal(FillerDetector.isFillerWord('"hum"'), true);
});

test('R1 Tier 2: Filler detection with zero-duration or invalid start/end timestamps', (t) => {
  const words = [
    { id: 'w1', text: 'éé', start: 1.0, end: 1.0 }, // zero duration
    { id: 'w2', text: 'tipo', start: -0.5, end: 0.0 } // negative start
  ];

  const detected = FillerDetector.detectFillers(words);
  assert.equal(detected.length, 2);

  const ranges = FillerDetector.getBatchRippleDeleteRanges(detected);
  assert.ok(ranges.length > 0);
  assert.ok(ranges[0].start >= 0); // start clamped to >= 0
});

test('R1 Tier 2: Transcript consisting ENTIRELY of filler words', (t) => {
  const words = [
    { id: 'w1', text: 'éé', start: 0.0, end: 0.5 },
    { id: 'w2', text: 'tipo', start: 0.5, end: 1.0 },
    { id: 'w3', text: 'né', start: 1.0, end: 1.5 }
  ];

  const detected = FillerDetector.detectFillers(words);
  assert.equal(detected.length, 3);

  const ranges = FillerDetector.getBatchRippleDeleteRanges(detected);
  // Contiguous fillers with padding should merge into 1 single deletion range
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].start, 0.0);
  assert.equal(ranges[0].end, 1.5);
});

test('R1 Tier 2: Alignment shift when deleting range that clips boundary words', (t) => {
  const words = [
    { id: 'w1', text: 'começo', start: 0.0, end: 1.0 },
    { id: 'w2', text: 'meio', start: 0.8, end: 1.5 }, // overlaps cut [0.9, 1.4]
    { id: 'w3', text: 'fim', start: 2.0, end: 2.5 }
  ];

  // Delete [0.9, 1.4], duration 0.5
  const updated = FillerDetector.preserveAlignmentAfterRipple(words, 0.9, 1.4);
  assert.ok(updated.length >= 2);
  const fimWord = updated.find(w => w.id === 'w3');
  assert.equal(fimWord.start.toFixed(2), '1.50');
  assert.equal(fimWord.end.toFixed(2), '2.00');
});

test('R1 Tier 2: Empty input arrays for filler detection', (t) => {
  assert.deepEqual(FillerDetector.detectFillers([]), []);
  assert.deepEqual(FillerDetector.detectFillers(null), []);
  assert.deepEqual(FillerDetector.getBatchRippleDeleteRanges([]), []);
  assert.deepEqual(FillerDetector.preserveAlignmentAfterRipple([], 0, 1), []);
});

// ============================================================
// R2 Boundary & Corner Cases (5 tests)
// ============================================================

test('R2 Tier 2: Undo/Redo on empty stack returns null gracefully', (t) => {
  const mgr = new UndoRedoManager();
  assert.equal(mgr.undo({ state: 'current' }), null);
  assert.equal(mgr.redo({ state: 'current' }), null);
  assert.equal(mgr.canUndo(), false);
  assert.equal(mgr.canRedo(), false);
});

test('R2 Tier 2: Exactly maxStackSize + 1 pushes drops earliest state', (t) => {
  const mgr = new UndoRedoManager({ maxStackSize: 2 });
  mgr.pushState({ id: 'state1' });
  mgr.pushState({ id: 'state2' });
  mgr.pushState({ id: 'state3' });

  assert.equal(mgr.getStackSizes().undo, 2);

  const popped1 = mgr.undo({ id: 'state4' });
  assert.equal(popped1.id, 'state3');
  const popped2 = mgr.undo(popped1);
  assert.equal(popped2.id, 'state2');

  // state1 should have been dropped
  assert.equal(mgr.canUndo(), false);
});

test('R2 Tier 2: Shortcut string parser handles whitespace and mixed case', (t) => {
  const mgr = new UndoRedoManager();
  mgr.pushState({ step: 1 });

  assert.deepEqual(mgr.handleShortcut(' ctrl + z ', { step: 2 }), { step: 1 });
  assert.deepEqual(mgr.handleShortcut('CTRL+Y', { step: 1 }), { step: 2 });
});

test('R2 Tier 2: Push null or undefined state handles without corruption', (t) => {
  const mgr = new UndoRedoManager();
  mgr.pushState(null);
  mgr.pushState(undefined);
  assert.equal(mgr.canUndo(), false);
});

test('R2 Tier 2: Rapid sequential undo/redo operations integrity', (t) => {
  const mgr = new UndoRedoManager();
  mgr.pushState({ v: 1 });
  mgr.pushState({ v: 2 });
  mgr.pushState({ v: 3 });

  let cur = { v: 4 };
  cur = mgr.undo(cur); // returns {v:3}
  cur = mgr.undo(cur); // returns {v:2}
  cur = mgr.redo(cur); // returns {v:3}
  cur = mgr.undo(cur); // returns {v:2}

  assert.equal(cur.v, 2);
});

// ============================================================
// R3 Boundary & Corner Cases (5 tests)
// ============================================================

test('R3 Tier 2: Invalid/negative track indices fall back safely', (t) => {
  const mgr = new TrackSelectionManager();
  const payload = mgr.createTrackPayload({
    mode: MODES.LINKED_AUDIO_VIDEO,
    audioTracks: [-1, 0],
    videoTracks: []
  });

  assert.equal(payload.includeLinkedVideo, true);
  assert.deepEqual(payload.audioTracks, [-1, 0]);
  assert.deepEqual(payload.videoTracks, [1]); // Fallback to default [1] when empty for video
});

test('R3 Tier 2: Extreme decimal precision formatting for ExtendScript', (t) => {
  const mgr = new TrackSelectionManager();
  const formatted = mgr.formatExtendScriptParams(1.000000001, 5.999999999, 0, 'out');

  assert.equal(formatted.args[0], '1.000');
  assert.equal(formatted.args[1], '6.000');
});

test('R3 Tier 2: Rapid mode toggles state consistency', (t) => {
  const mgr = new TrackSelectionManager();
  for (let i = 0; i < 100; i++) {
    mgr.toggleLinkedTracks();
  }
  // Even number of toggles returns to initial state
  assert.equal(mgr.mode, MODES.AUDIO_ONLY);
});

test('R3 Tier 2: Malformed JSON string validation', (t) => {
  const mgr = new TrackSelectionManager();
  assert.equal(mgr.validateTrackPayload('not-json'), false);
  assert.equal(mgr.validateTrackPayload(12345), false);
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: true }), false); // missing audioTracks
});

test('R3 Tier 2: Parameter formatting with default empty values', (t) => {
  const mgr = new TrackSelectionManager();
  const formatted = mgr.formatExtendScriptParams(null, undefined, null, null);
  assert.equal(formatted.args[0], '0');
  assert.equal(formatted.args[1], '0');
  assert.equal(formatted.args[2], '0');
  assert.equal(formatted.args[3], 'in');
});

// ============================================================
// R4 Boundary & Corner Cases (5 tests)
// ============================================================

test('R4 Tier 2: Exact boundary threshold score (conf === threshold)', (t) => {
  const filter = new ConfidenceFilter(0.7);
  // Exact 0.70 is NOT strictly below threshold, so NOT low confidence
  assert.equal(filter.isLowConfidence(0.70), false);
  const classified = filter.classifyWord({ id: 'w1', text: 'limiar', conf: 0.70 });
  assert.equal(classified.isLowConfidence, false);
  assert.equal(classified.visualClass, 'normal-confidence');
});

test('R4 Tier 2: Missing confidence (null or undefined) treatment', (t) => {
  const filter = new ConfidenceFilter(0.7);
  assert.equal(filter.isLowConfidence(null), true);
  assert.equal(filter.isLowConfidence(undefined), true);
  assert.equal(filter.isLowConfidence(NaN), true);

  const classified = filter.classifyWord({ id: 'w1', text: 'sem_score' });
  assert.equal(classified.isLowConfidence, true);
  assert.equal(classified.visualClass, 'low-confidence-highlight');
});

test('R4 Tier 2: Dynamic threshold clamping to [0.0, 1.0]', (t) => {
  const filter = new ConfidenceFilter();

  filter.setCustomThreshold(-0.5);
  assert.equal(filter.threshold, 0.0);

  filter.setCustomThreshold(1.8);
  assert.equal(filter.threshold, 1.0);
});

test('R4 Tier 2: String representation of confidence values', (t) => {
  const filter = new ConfidenceFilter(0.7);
  const word = { id: 'w1', text: 'str', conf: '0.65' };
  const classified = filter.classifyWord(word);

  assert.equal(classified.isLowConfidence, true);
  assert.equal(classified.conf, 0.65);
});

test('R4 Tier 2: Extreme threshold settings (0.0 and 1.0)', (t) => {
  const filterZero = new ConfidenceFilter(0.0);
  // At threshold 0.0, conf >= 0 is never low confidence
  assert.equal(filterZero.isLowConfidence(0.0), false);
  assert.equal(filterZero.isLowConfidence(0.5), false);

  const filterMax = new ConfidenceFilter(1.0);
  // At threshold 1.0, everything < 1.0 is low confidence
  assert.equal(filterMax.isLowConfidence(0.999), true);
  assert.equal(filterMax.isLowConfidence(1.0), false);
});

// ============================================================
// R5 Boundary & Corner Cases (5 tests)
// ============================================================

test('R5 Tier 2: Timeline duration of 0 seconds gap detection', (t) => {
  const gaps = IncrementalMerge.detectTimelineGaps(0, []);
  assert.deepEqual(gaps, []);
});

test('R5 Tier 2: Perfectly back-to-back words (w1.end === w2.start)', (t) => {
  const words = [
    { id: 'w1', start: 0.0, end: 2.0 },
    { id: 'w2', start: 2.0, end: 4.0 }
  ];
  const gaps = IncrementalMerge.detectTimelineGaps(4.0, words, { minGapSec: 0.5 });
  assert.deepEqual(gaps, []);
});

test('R5 Tier 2: Merging segments with micro-second timestamp collisions', (t) => {
  const existing = [{ id: 'w1', text: 'base', start: 1.000, end: 1.500 }];
  const incoming = [{ id: 'w2', text: 'base', start: 1.001, end: 1.501 }]; // collision

  const merged = IncrementalMerge.mergeNewSegments(existing, incoming);
  assert.equal(merged.length, 1); // duplicate suppressed
});

test('R5 Tier 2: Fully transcribed timeline produces zero gaps', (t) => {
  const words = [
    { id: 'w1', start: 0.0, end: 5.0 },
    { id: 'w2', start: 5.0, end: 10.0 }
  ];
  const gaps = IncrementalMerge.detectTimelineGaps(10.0, words, { minGapSec: 0.1 });
  assert.equal(gaps.length, 0);
});

test('R5 Tier 2: Merging unsorted new segment batch preserves sort order', (t) => {
  const existing = [{ id: 'w2', text: 'dois', start: 2.0, end: 3.0 }];
  const incoming = [
    { id: 'w3', text: 'três', start: 4.0, end: 5.0 },
    { id: 'w1', text: 'um', start: 0.5, end: 1.0 }
  ];

  const merged = IncrementalMerge.mergeNewSegments(existing, incoming);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'w1');
  assert.equal(merged[1].id, 'w2');
  assert.equal(merged[2].id, 'w3');
});
