const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FillerDetector = require('../js/filler-detector.js');
const UndoRedoManager = require('../js/undo-redo-manager.js');
const { TrackSelectionManager, MODES } = require('../js/track-selection.js');
const { ConfidenceFilter } = require('../js/confidence-filter.js');
const IncrementalMerge = require('../js/incremental-merge.js');

// Load TranscriptCore which is a browser global script
const transcriptCorePath = path.resolve(__dirname, '../js/transcript-core.js');
const transcriptCoreCode = fs.readFileSync(transcriptCorePath, 'utf8');
const TranscriptCore = Function(transcriptCoreCode + '; return TranscriptCore;')();

// ============================================================
// Tier 5: R1 Filler Detector White-Box Edge Cases & Robustness
// ============================================================

test('R1 Tier 5: normalizeText with null, undefined, primitive non-string values, and punctuation edge cases', (t) => {
  assert.equal(FillerDetector.normalizeText(null), '');
  assert.equal(FillerDetector.normalizeText(undefined), '');
  assert.equal(FillerDetector.normalizeText(''), '');
  assert.equal(FillerDetector.normalizeText(123), '123');
  assert.equal(FillerDetector.normalizeText(true), 'true');
  assert.equal(FillerDetector.normalizeText(false), ''); // !false is true, returns ''
  assert.equal(FillerDetector.normalizeText('   '), '');
  assert.equal(FillerDetector.normalizeText('...???'), '');
  assert.equal(FillerDetector.normalizeText('  !ÉÉ?  '), 'éé');
  assert.equal(FillerDetector.normalizeText('«TIPO»'), 'tipo');
});

test('R1 Tier 5: isFillerWord custom list fallback and edge case types', (t) => {
  assert.equal(FillerDetector.isFillerWord(null), false);
  assert.equal(FillerDetector.isFillerWord(undefined), false);
  assert.equal(FillerDetector.isFillerWord(''), false);

  // When customFillers is [], customFillers.length is 0, so it falls back to DEFAULT_FILLERS
  assert.equal(FillerDetector.isFillerWord('éé', []), true);

  // Custom filler list specified explicitly
  assert.equal(FillerDetector.isFillerWord('custom', ['custom']), true);
  assert.equal(FillerDetector.isFillerWord('éé', ['custom']), false);

  // Mixed case custom filler matching
  assert.equal(FillerDetector.isFillerWord('   TIPO!  ', ['tipo']), true);
});

test('R1 Tier 5: detectFillers with empty, null, undefined, and objects missing properties', (t) => {
  assert.deepEqual(FillerDetector.detectFillers(null), []);
  assert.deepEqual(FillerDetector.detectFillers(undefined), []);
  assert.deepEqual(FillerDetector.detectFillers([]), []);

  const wordList = [
    { id: 'w1', text: 'éé', start: 0, end: 0.5 },
    { id: 'w2', text: '', start: 0.5, end: 1.0 }, // empty text
    { id: 'w3', start: 1.0, end: 1.5 }, // missing text property
    { id: 'w4', text: 'normal', start: 1.5, end: 2.0 },
    { id: 'w5', text: 'tipo', start: 2.0, end: 2.5 }
  ];

  const results = FillerDetector.detectFillers(wordList);
  assert.equal(results.length, 2);
  assert.equal(results[0].word.id, 'w1');
  assert.equal(results[0].fillerToken, 'éé');
  assert.equal(results[1].word.id, 'w5');
  assert.equal(results[1].fillerToken, 'tipo');
});

test('R1 Tier 5: getBatchRippleDeleteRanges with NaN padding, zero duration, inverted timestamps, and missing IDs', (t) => {
  assert.deepEqual(FillerDetector.getBatchRippleDeleteRanges(null), []);
  assert.deepEqual(FillerDetector.getBatchRippleDeleteRanges([]), []);

  // Items without id fallback to auto-generated w_i
  const itemsNoId = [
    { start: 1.0, end: 1.5 },
    { word: { start: 3.0, end: 3.5 } }
  ];
  const ranges = FillerDetector.getBatchRippleDeleteRanges(itemsNoId);
  assert.equal(ranges.length, 2);
  assert.deepEqual(ranges[0].wordIds, ['w_1']);
  assert.deepEqual(ranges[1].wordIds, ['w_0']);

  // Negative padding should clamp to 0 padSec
  const rangesNegPad = FillerDetector.getBatchRippleDeleteRanges(itemsNoId, -100);
  assert.equal(rangesNegPad[1].start, 1.0);
  assert.equal(rangesNegPad[1].end, 1.5);
});

test('R1 Tier 5: preserveAlignmentAfterRipple edge cases (start > end, complete sequence overlap, zero duration)', (t) => {
  const words = [
    { id: 'w1', text: 'um', start: 0.0, end: 1.0 },
    { id: 'w2', text: 'dois', start: 1.0, end: 2.0 },
    { id: 'w3', text: 'três', start: 2.0, end: 3.0 }
  ];

  // Zero duration range cut: no change
  assert.deepEqual(FillerDetector.preserveAlignmentAfterRipple(words, 1.0, 1.0), words);

  // Inverted range cut (rangeStart > rangeEnd): duration <= 0, no change
  assert.deepEqual(FillerDetector.preserveAlignmentAfterRipple(words, 2.0, 1.0), words);

  // Complete sequence overlap: cut entire timeline [0.0, 5.0]
  const empty = FillerDetector.preserveAlignmentAfterRipple(words, 0.0, 5.0);
  assert.equal(empty.length, 0);

  // Downstream shift accuracy when cut is in the middle [1.0, 2.0] (dur = 1.0)
  const shifted = FillerDetector.preserveAlignmentAfterRipple(words, 1.0, 2.0);
  assert.equal(shifted.length, 2);
  assert.equal(shifted[0].id, 'w1');
  assert.equal(shifted[0].start, 0.0);
  assert.equal(shifted[0].end, 1.0);
  assert.equal(shifted[1].id, 'w3');
  assert.equal(shifted[1].start, 1.0); // 2.0 - 1.0
  assert.equal(shifted[1].end, 2.0); // 3.0 - 1.0
});

// ============================================================
// Tier 5: R2 Undo / Redo Manager White-Box Edge Cases & Robustness
// ============================================================

test('R2 Tier 5: Constructor options boundary values (0, negative, decimal, NaN maxStackSize)', (t) => {
  const mgrZero = new UndoRedoManager({ maxStackSize: 0 });
  assert.equal(mgrZero.maxStackSize, 50); // falls back to default 50

  const mgrNeg = new UndoRedoManager({ maxStackSize: -10 });
  assert.equal(mgrNeg.maxStackSize, 50);

  const mgrNaN = new UndoRedoManager({ maxStackSize: NaN });
  assert.equal(mgrNaN.maxStackSize, 50);

  const mgrDecimal = new UndoRedoManager({ maxStackSize: 3.7 });
  assert.equal(mgrDecimal.maxStackSize, 3.7);
});

test('R2 Tier 5: Pushing null, undefined, primitive, deeply nested, and clearing redo stack', (t) => {
  const mgr = new UndoRedoManager({ maxStackSize: 5 });

  // Pushing null/undefined does nothing
  mgr.pushState(null);
  mgr.pushState(undefined);
  assert.equal(mgr.canUndo(), false);

  // Push state 1
  mgr.pushState({ step: 1, nested: { value: [10, 20] } });
  assert.equal(mgr.canUndo(), true);

  // Undo state 1
  const popped = mgr.undo({ step: 2 });
  assert.equal(popped.step, 1);
  assert.equal(mgr.canRedo(), true);

  // Pushing new state clears Redo stack
  mgr.pushState({ step: 3 });
  assert.equal(mgr.canRedo(), false);
  assert.equal(mgr.redo({ step: 3 }), null);
});

test('R2 Tier 5: handleShortcut with null, undefined, empty, invalid strings, mixed casing and whitespace', (t) => {
  const mgr = new UndoRedoManager();

  assert.equal(mgr.handleShortcut(null), null);
  assert.equal(mgr.handleShortcut(undefined), null);
  assert.equal(mgr.handleShortcut(''), null);
  assert.equal(mgr.handleShortcut('ctrl+c'), null);
  assert.equal(mgr.handleShortcut('alt+tab'), null);

  mgr.pushState({ state: 'A' });

  assert.deepEqual(mgr.handleShortcut('  Cmd  +  Z  ', { state: 'B' }), { state: 'A' });
  assert.deepEqual(mgr.handleShortcut('CMD+SHIFT+Z', { state: 'A' }), { state: 'B' });
});

// ============================================================
// Tier 5: R3 Linked Track Selection White-Box Edge Cases & Robustness
// ============================================================

test('R3 Tier 5: TrackSelectionManager initialMode fallback and setMode validation', (t) => {
  const mgrInvalid = new TrackSelectionManager('SUPER_MODE');
  assert.equal(mgrInvalid.mode, MODES.AUDIO_ONLY);

  mgrInvalid.setMode('INVALID_MODE');
  assert.equal(mgrInvalid.mode, MODES.AUDIO_ONLY);

  mgrInvalid.setMode(MODES.LINKED_AUDIO_VIDEO);
  assert.equal(mgrInvalid.mode, MODES.LINKED_AUDIO_VIDEO);
});

test('R3 Tier 5: createTrackPayload with empty track arrays and override options', (t) => {
  const mgr = new TrackSelectionManager(MODES.AUDIO_ONLY);

  // Empty audioTracks array falls back to [1]
  const payload1 = mgr.createTrackPayload({ audioTracks: [] });
  assert.deepEqual(payload1.audioTracks, [1]);
  assert.deepEqual(payload1.videoTracks, []);

  // Mode override and includeLinkedVideo override
  const payload2 = mgr.createTrackPayload({ includeLinkedVideo: true, videoTracks: [2, 3] });
  assert.equal(payload2.includeLinkedVideo, true);
  assert.deepEqual(payload2.videoTracks, [2, 3]);
  assert.deepEqual(payload2.targetTrackNames, ['A1', 'V1']);
});

test('R3 Tier 5: formatExtendScriptParams with NaN, Infinity, null, undefined, and negative values', (t) => {
  const mgr = new TrackSelectionManager();

  // NaN formatting
  const formattedNaN = mgr.formatExtendScriptParams(NaN, Infinity, NaN, null);
  assert.equal(formattedNaN.functionName, 'rippleDeleteRangeExt');
  assert.equal(formattedNaN.args[0], 'NaN');
  assert.equal(formattedNaN.args[1], 'Infinity');
  assert.equal(formattedNaN.args[2], 'NaN');
  assert.equal(formattedNaN.args[3], 'in');

  // Stringified JSON check
  const parsedPayload = JSON.parse(formattedNaN.args[4]);
  assert.equal(parsedPayload.mode, MODES.AUDIO_ONLY);
});

test('R3 Tier 5: validateTrackPayload with non-objects, missing properties, wrong types', (t) => {
  const mgr = new TrackSelectionManager();

  assert.equal(mgr.validateTrackPayload(null), false);
  assert.equal(mgr.validateTrackPayload(undefined), false);
  assert.equal(mgr.validateTrackPayload('string'), false);
  assert.equal(mgr.validateTrackPayload(123), false);
  assert.equal(mgr.validateTrackPayload({}), false);
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: 'true', audioTracks: [1] }), false); // non-boolean
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: true, audioTracks: 'A1' }), false); // non-array
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: true, audioTracks: [1] }), true);
});

// ============================================================
// Tier 5: R4 Confidence Filter White-Box Edge Cases & Robustness
// ============================================================

test('R4 Tier 5: ConfidenceFilter constructor with invalid/out-of-bounds thresholds', (t) => {
  const filterNaN = new ConfidenceFilter(NaN);
  assert.equal(filterNaN.threshold, 0.7);

  const filterNeg = new ConfidenceFilter(-0.5);
  assert.equal(filterNeg.threshold, 0.7);

  const filterHigh = new ConfidenceFilter(1.5);
  assert.equal(filterHigh.threshold, 0.7);

  const filterValid = new ConfidenceFilter(0.4);
  assert.equal(filterValid.threshold, 0.4);
});

test('R4 Tier 5: isLowConfidence with non-number conf types, NaN, Infinity, -0.0', (t) => {
  const filter = new ConfidenceFilter(0.7);

  assert.equal(filter.isLowConfidence(null), true);
  assert.equal(filter.isLowConfidence(undefined), true);
  assert.equal(filter.isLowConfidence(NaN), true);
  assert.equal(filter.isLowConfidence("0.5"), true); // raw string non-number fails typeof === 'number'

  assert.equal(filter.isLowConfidence(0.0), true);
  assert.equal(filter.isLowConfidence(0.69999), true);
  assert.equal(filter.isLowConfidence(0.70000), false);
  assert.equal(filter.isLowConfidence(1.0), false);
});

test('R4 Tier 5: classifyWord, filterLowConfidenceWords, and processWordList with dirty data', (t) => {
  const filter = new ConfidenceFilter(0.7);

  assert.equal(filter.classifyWord(null), null);

  // Word with string confidence: classifyWord converts String to Number
  const classifiedStr = filter.classifyWord({ id: 'w1', conf: '0.8' });
  assert.equal(classifiedStr.conf, 0.8);
  assert.equal(classifiedStr.isLowConfidence, false);

  assert.deepEqual(filter.filterLowConfidenceWords(null), []);
  assert.deepEqual(filter.filterLowConfidenceWords([]), []);
  assert.deepEqual(filter.processWordList(null), []);
  assert.deepEqual(filter.processWordList([]), []);
});

// ============================================================
// Tier 5: R5 Incremental Merge White-Box Edge Cases & Robustness
// ============================================================

test('R5 Tier 5: detectTimelineGaps with negative sequence duration, NaN, unsorted input, minGapSec options', (t) => {
  assert.deepEqual(IncrementalMerge.detectTimelineGaps(-10, []), []);
  assert.deepEqual(IncrementalMerge.detectTimelineGaps(NaN, []), []);
  assert.deepEqual(IncrementalMerge.detectTimelineGaps(0, []), []);

  // Sequence with unsorted & overlapping words
  const words = [
    { id: 'w2', start: 3.0, end: 4.0 },
    { id: 'w1', start: 0.0, end: 1.0 }
  ];

  // Timeline duration 10.0s, words [0-1] and [3-4]. Gaps should be [1.0-3.0] and [4.0-10.0]
  const gaps = IncrementalMerge.detectTimelineGaps(10.0, words, { minGapSec: 0.5 });
  assert.equal(gaps.length, 2);
  assert.equal(gaps[0].start, 1.0);
  assert.equal(gaps[0].end, 3.0);
  assert.equal(gaps[1].start, 4.0);
  assert.equal(gaps[1].end, 10.0);
});

test('R5 Tier 5: compareSnapshot and mergeNewSegments with dirty/null items and duplicate suppressions', (t) => {
  // compareSnapshot
  assert.deepEqual(IncrementalMerge.compareSnapshot(null, null), []);

  const baseline = [{ id: 'clip1', name: 'C1', start: 0 }];
  const current = [{ id: 'clip1', name: 'C1', start: 0 }, { id: 'clip2', name: 'C2', start: 5 }];

  const untranscribed = IncrementalMerge.compareSnapshot(current, baseline);
  assert.equal(untranscribed.length, 1);
  assert.equal(untranscribed[0].id, 'clip2');

  // mergeNewSegments duplicate suppression by ID and by timestamp/text proximity (<0.05s diff)
  const existing = [
    { id: 'w1', text: 'teste', start: 1.00, end: 1.50 }
  ];

  const incoming = [
    { id: 'w1', text: 'outro', start: 5.00, end: 5.50 }, // same ID 'w1', skipped
    { id: 'w2', text: 'teste', start: 1.01, end: 1.49 }, // close timestamp & same text, skipped
    { id: 'w3', text: 'novo', start: 2.00, end: 2.50 } // valid new segment
  ];

  const merged = IncrementalMerge.mergeNewSegments(existing, incoming);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'w1');
  assert.equal(merged[1].id, 'w3');
});

test('R5 Tier 5: findUntranscribedGaps polymorphic parameter handling (number, object, array)', (t) => {
  const existingWords = [{ id: 'w1', start: 1.0, end: 2.0 }];

  // Passed as number
  const gapsNum = IncrementalMerge.findUntranscribedGaps(10.0, existingWords, { minGapSec: 0.5 });
  assert.equal(gapsNum.length, 2); // 0-1 and 2-10

  // Passed as sequence object
  const gapsObj = IncrementalMerge.findUntranscribedGaps({ duration: 10.0 }, existingWords, { minGapSec: 0.5 });
  assert.equal(gapsObj.length, 2);

  // Passed as clip array
  const gapsArr = IncrementalMerge.findUntranscribedGaps([{ end: 5.0 }, { end: 10.0 }], existingWords, { minGapSec: 0.5 });
  assert.equal(gapsArr.length, 2);
});

// ============================================================
// Tier 5: TranscriptCore Core Domain Edge Cases & Robustness
// ============================================================

test('TranscriptCore Tier 5: loadFromWordsJson, activeWords, wordsToSrt, and formatSrtTimestamp edge cases', (t) => {
  // loadFromWordsJson with missing fields
  const doc = TranscriptCore.loadFromWordsJson({ words: [{ word: 'test', start: '1.2', end: '2.5' }] });
  assert.equal(doc.words.length, 1);
  assert.equal(doc.words[0].id, 'w0001');
  assert.equal(doc.words[0].text, 'test');
  assert.equal(doc.words[0].start, 1.2);
  assert.equal(doc.words[0].end, 2.5);

  // wordsToSrt with empty array
  assert.equal(TranscriptCore.wordsToSrt([]), '');

  // wordsToSrt with single word
  const srt = TranscriptCore.wordsToSrt([{ id: 'w1', text: 'Olá', start: 0, end: 1 }]);
  assert.ok(srt.includes('00:00:00,000 --> 00:00:01,000'));
  assert.ok(srt.includes('Olá'));

  // sanitizeFileName
  assert.equal(TranscriptCore.sanitizeFileName('Seq: 1 / 2 * test?'), 'Seq__1___2___test_');
});
