/**
 * Tier 5 White-Box Adversarial Stress Testing Suite
 * Verifies Concurrency, Boundary Limits, Portuguese Filler Word Edge Cases,
 * Undo/Redo Max Stack Depth, and Incremental Merge Timestamp Ordering.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const UndoRedoManager = require('../js/undo-redo-manager.js');
const FillerDetector = require('../js/filler-detector.js');
const { TrackSelectionManager, MODES } = require('../js/track-selection.js');
const IncrementalMerge = require('../js/incremental-merge.js');

// Load browser IIFE module safely in Node test harness
const transcriptCoreCode = fs.readFileSync(path.resolve(__dirname, '../js/transcript-core.js'), 'utf8');
const TranscriptCore = (new Function(transcriptCoreCode + '\nreturn TranscriptCore;'))();

// ============================================================
// Area 1: Max Stack Depth Boundaries in Undo/Redo Manager
// ============================================================

test('Tier 5 - UndoRedo: Max stack size eviction and FIFO bound maintenance', (t) => {
  const manager = new UndoRedoManager({ maxStackSize: 5 });
  for (let i = 1; i <= 20; i++) {
    manager.pushState({ step: i, text: `state_${i}` });
  }

  const sizes = manager.getStackSizes();
  assert.equal(sizes.undo, 5, 'Undo stack size must be clamped to maxStackSize (5)');
  assert.equal(sizes.max, 5);

  // Evicted states 1..15, remaining top elements are 16..20
  const expectedSteps = [20, 19, 18, 17, 16];
  for (let step of expectedSteps) {
    assert.equal(manager.canUndo(), true);
    const popped = manager.undo({ step: step, current: true });
    assert.equal(popped.step, step);
  }

  assert.equal(manager.canUndo(), false);
  assert.equal(manager.undo({ current: true }), null);
});

test('Tier 5 - UndoRedo: Repeated undo/redo on empty stacks', (t) => {
  const manager = new UndoRedoManager({ maxStackSize: 10 });
  assert.equal(manager.canUndo(), false);
  assert.equal(manager.canRedo(), false);

  for (let i = 0; i < 20; i++) {
    assert.equal(manager.undo(), null);
    assert.equal(manager.redo(), null);
  }

  assert.equal(manager.getStackSizes().undo, 0);
  assert.equal(manager.getStackSizes().redo, 0);
});

test('Tier 5 - UndoRedo: Redo stack purging on new action', (t) => {
  const manager = new UndoRedoManager({ maxStackSize: 10 });
  manager.pushState({ v: 1 });
  manager.pushState({ v: 2 });
  manager.pushState({ v: 3 });

  manager.undo({ v: 3 }); // undo to v2, redo has v3
  manager.undo({ v: 2 }); // undo to v1, redo has v3, v2
  assert.equal(manager.getStackSizes().redo, 2);

  // New action pushed
  manager.pushState({ v: 4 });
  assert.equal(manager.getStackSizes().redo, 0, 'Redo stack must be cleared when a new action is pushed');
  assert.equal(manager.canRedo(), false);
  assert.equal(manager.redo({ v: 4 }), null);
});

test('Tier 5 - UndoRedo: Edge case maxStackSize options (negative, float, invalid types)', (t) => {
  const m1 = new UndoRedoManager({ maxStackSize: 0 });
  assert.equal(m1.maxStackSize, 50, 'maxStackSize 0 falls back to default 50');

  const m2 = new UndoRedoManager({ maxStackSize: -10 });
  assert.equal(m2.maxStackSize, 50, 'Negative maxStackSize falls back to default 50');

  const m3 = new UndoRedoManager({ maxStackSize: 3.8 });
  assert.equal(m3.maxStackSize, 3.8);
  m3.pushState({ a: 1 });
  m3.pushState({ a: 2 });
  m3.pushState({ a: 3 });
  m3.pushState({ a: 4 });
  assert.ok(m3.getStackSizes().undo <= 4);

  const m4 = new UndoRedoManager({ maxStackSize: '15' });
  assert.equal(m4.maxStackSize, 50, 'String representation falls back to default 50');
});

test('Tier 5 - UndoRedo: handleShortcut combo variations and case insensitivity', (t) => {
  const manager = new UndoRedoManager();
  manager.pushState({ state: 'initial' });

  const currentState = { state: 'modified' };

  // Undo triggers
  const u1 = manager.handleShortcut('CTRL+Z', currentState);
  assert.deepEqual(u1, { state: 'initial' });

  const u2 = manager.handleShortcut('  cmd  +  z  ', { state: 'restored' });
  assert.equal(u2, null, 'Cannot undo past stack end');

  // Redo triggers
  const r1 = manager.handleShortcut('Ctrl+Y', { state: 'initial' });
  assert.deepEqual(r1, { state: 'modified' });

  const r2 = manager.handleShortcut('cmd+shift+z', { state: 'redo1' });
  assert.equal(r2, null, 'No more redos');

  assert.equal(manager.handleShortcut('alt+z', currentState), null);
  assert.equal(manager.handleShortcut('', currentState), null);
  assert.equal(manager.handleShortcut(null, currentState), null);
});

test('Tier 5 - UndoRedo: Deep clone isolation against in-place mutations', (t) => {
  const manager = new UndoRedoManager();
  const originalState = { words: [{ id: 'w1', text: 'original' }] };

  manager.pushState(originalState);
  // Mutate original state in place
  originalState.words[0].text = 'MUTATED';

  const popped = manager.undo({ words: [{ id: 'w1', text: 'current' }] });
  assert.equal(popped.words[0].text, 'original', 'Pushed state snapshot must be insulated from external mutations');
});

// ============================================================
// Area 2: Multiple Rapid Consecutive Actions & Concurrency Stress
// ============================================================

test('Tier 5 - Stress: 50 rapid consecutive batch delete -> undo -> redo cycles', (t) => {
  const undoRedo = new UndoRedoManager({ maxStackSize: 100 });

  let initialDoc = TranscriptCore.emptyDoc();
  initialDoc.words = [
    { id: 'w1', text: 'olá', start: 0.0, end: 0.5 },
    { id: 'w2', text: 'éé', start: 0.5, end: 1.0 },
    { id: 'w3', text: 'mundo', start: 1.0, end: 1.5 },
    { id: 'w4', text: 'tipo', start: 1.5, end: 2.0 },
    { id: 'w5', text: 'teste', start: 2.0, end: 2.5 }
  ];

  let currentDoc = TranscriptCore.cloneDoc(initialDoc);

  for (let cycle = 0; cycle < 50; cycle++) {
    // 1. Push state before edit
    undoRedo.pushState(TranscriptCore.cloneDoc(currentDoc));

    // 2. Detect fillers and batch delete
    const detected = FillerDetector.detectFillers(currentDoc.words);
    assert.equal(detected.length, 2);
    const ranges = FillerDetector.getBatchRippleDeleteRanges(detected, 0);

    for (let r of ranges) {
      currentDoc = TranscriptCore.applyRippleToDoc(currentDoc, r.start, r.end);
    }

    assert.equal(currentDoc.words.length, 3);
    assert.equal(currentDoc.words[0].text, 'olá');
    assert.equal(currentDoc.words[1].text, 'mundo');
    assert.equal(currentDoc.words[2].text, 'teste');

    // 3. Undo
    currentDoc = undoRedo.undo(currentDoc);
    assert.equal(currentDoc.words.length, 5, 'Undo must restore all 5 original words');
    assert.equal(currentDoc.words[1].text, 'éé');

    // 4. Redo
    currentDoc = undoRedo.redo(currentDoc);
    assert.equal(currentDoc.words.length, 3, 'Redo must re-apply the batch delete');

    // 5. Undo back to initial for next cycle iteration
    currentDoc = undoRedo.undo(currentDoc);
  }

  assert.deepEqual(currentDoc.words, initialDoc.words, 'Document words must suffer zero drift after 50 rapid cycles');
});

test('Tier 5 - Stress: Batch ripple delete range order (Reverse Chronological Requirement)', (t) => {
  const fillers = [
    { word: { id: 'w1', start: 1.0, end: 1.5 } },
    { word: { id: 'w2', start: 5.0, end: 5.5 } },
    { word: { id: 'w3', start: 3.0, end: 3.5 } },
    { word: { id: 'w4', start: 8.0, end: 8.5 } }
  ];

  const ranges = FillerDetector.getBatchRippleDeleteRanges(fillers, 100);
  assert.equal(ranges.length, 4);

  // Verify strict reverse chronological order (highest start timestamp first)
  for (let i = 0; i < ranges.length - 1; i++) {
    assert.ok(ranges[i].start > ranges[i + 1].start, `Range at ${i} (${ranges[i].start}) must be > Range at ${i+1} (${ranges[i+1].start})`);
  }
});

test('Tier 5 - Stress: Interleaved text overrides, ripple deletes, and undo stack', (t) => {
  const undoRedo = new UndoRedoManager({ maxStackSize: 10 });
  let doc = TranscriptCore.emptyDoc();
  doc.words = [
    { id: 'w1', text: 'primeira', start: 0.0, end: 1.0 },
    { id: 'w2', text: 'segunda', start: 1.0, end: 2.0 },
    { id: 'w3', text: 'terceira', start: 2.0, end: 3.0 }
  ];

  // Action 1: Text override w1
  undoRedo.pushState(TranscriptCore.cloneDoc(doc));
  doc = TranscriptCore.setTextOverride(doc, 'w1', 'EDITADA');

  // Action 2: Ripple delete w2 (1.0 - 2.0s)
  undoRedo.pushState(TranscriptCore.cloneDoc(doc));
  doc = TranscriptCore.applyRippleToDoc(doc, 1.0, 2.0);

  assert.equal(doc.words.length, 2);
  assert.equal(doc.words[0].text, 'EDITADA');
  assert.equal(doc.words[1].text, 'terceira');
  assert.equal(doc.words[1].start, 1.0); // shifted left by 1s

  // Undo Action 2
  doc = undoRedo.undo(doc);
  assert.equal(doc.words.length, 3);
  assert.equal(doc.words[0].text, 'EDITADA');
  assert.equal(doc.words[1].text, 'segunda');

  // Undo Action 1
  doc = undoRedo.undo(doc);
  assert.equal(doc.words[0].text, 'primeira');
});

// ============================================================
// Area 3: Linked Track Selection Toggle State Flips
// ============================================================

test('Tier 5 - TrackSelection: Rapid state flips and payload consistency', (t) => {
  const manager = new TrackSelectionManager(MODES.AUDIO_ONLY);

  for (let i = 0; i < 100; i++) {
    const newMode = manager.toggleLinkedTracks();
    if (i % 2 === 0) {
      assert.equal(newMode, MODES.LINKED_AUDIO_VIDEO);
      const payload = manager.createTrackPayload();
      assert.equal(payload.includeLinkedVideo, true);
      assert.deepEqual(payload.targetTrackNames, ['A1', 'V1']);
    } else {
      assert.equal(newMode, MODES.AUDIO_ONLY);
      const payload = manager.createTrackPayload();
      assert.equal(payload.includeLinkedVideo, false);
      assert.deepEqual(payload.targetTrackNames, ['A1']);
    }
  }
});

test('Tier 5 - TrackSelection: ExtendScript parameter formatting with edge cases', (t) => {
  const manager = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);

  // Integer timestamps
  const res1 = manager.formatExtendScriptParams(1, 5, 0, 'in');
  assert.equal(res1.args[0], '1.000');
  assert.equal(res1.args[1], '5.000');
  assert.equal(res1.args[2], '0');
  assert.equal(res1.args[3], 'in');

  // Float timestamps & custom options
  const res2 = manager.formatExtendScriptParams(0.1234, 12.9876, 50, 'out');
  assert.equal(res2.args[0], '0.123');
  assert.equal(res2.args[1], '12.988');
  assert.equal(res2.args[2], '50');
  assert.equal(res2.args[3], 'out');

  // String / Falsy boundary values
  const res3 = manager.formatExtendScriptParams(null, undefined, null, null);
  assert.equal(res3.args[0], '0');
  assert.equal(res3.args[1], '0');
  assert.equal(res3.args[2], '0');
  assert.equal(res3.args[3], 'in');
});

test('Tier 5 - TrackSelection: validateTrackPayload boundary rules', (t) => {
  const manager = new TrackSelectionManager();

  assert.equal(manager.validateTrackPayload(null), false);
  assert.equal(manager.validateTrackPayload(undefined), false);
  assert.equal(manager.validateTrackPayload('string'), false);
  assert.equal(manager.validateTrackPayload({ includeLinkedVideo: true }), false, 'Missing audioTracks array');
  assert.equal(manager.validateTrackPayload({ includeLinkedVideo: 'true', audioTracks: [1] }), false, 'includeLinkedVideo must be boolean');
  assert.equal(manager.validateTrackPayload({ includeLinkedVideo: false, audioTracks: [1] }), true);
});

// ============================================================
// Area 4: Portuguese Filler Word Detection Edge Cases
// ============================================================

test('Tier 5 - FillerDetector: Full Portuguese filler list case-insensitivity & accents', (t) => {
  const fillersToTest = [
    { raw: 'ÉÉ', expected: 'éé' },
    { raw: 'é', expected: 'é' },
    { raw: 'TIPO', expected: 'tipo' },
    { raw: 'NÉ', expected: 'né' },
    { raw: 'Né', expected: 'né' },
    { raw: 'HUM', expected: 'hum' },
    { raw: 'AH', expected: 'ah' },
    { raw: 'AHN', expected: 'ahn' },
    { raw: 'ER', expected: 'er' },
    { raw: 'ÃH', expected: 'ãh' },
    { raw: 'Ãh', expected: 'ãh' },
    { raw: 'ENTÃO', expected: 'então' },
    { raw: 'OU SEJA', expected: 'ou seja' },
    { raw: 'SABE', expected: 'sabe' },
    { raw: 'TÁ', expected: 'tá' },
    { raw: 'BOM', expected: 'bom' },
    { raw: 'VIU', expected: 'viu' }
  ];

  fillersToTest.forEach((item) => {
    assert.equal(FillerDetector.isFillerWord(item.raw), true, `Failed to recognize Portuguese filler: ${item.raw}`);
  });
});

test('Tier 5 - FillerDetector: Trailing / leading punctuation & brackets', (t) => {
  const paddedFillers = [
    'né?',
    'né?!',
    'tipo,',
    '...tipo...',
    '«né»',
    '(hum)',
    '[ah]',
    '{er}',
    'éé!!!',
    '-sabe-',
    '“então”',
    '“tá”:'
  ];

  paddedFillers.forEach((str) => {
    assert.equal(FillerDetector.isFillerWord(str), true, `Failed for punctuated filler: ${str}`);
  });
});

test('Tier 5 - FillerDetector: Substring & false-positive protection', (t) => {
  const nonFillers = [
    'névoa',
    'tipografia',
    'saber',
    'bomba',
    'viúva',
    'entãozinho',
    'bomboniere',
    'tábua',
    'humano'
  ];

  nonFillers.forEach((str) => {
    assert.equal(FillerDetector.isFillerWord(str), false, `False positive detected for non-filler: ${str}`);
  });
});

test('Tier 5 - FillerDetector: Custom filler list with mixed casing and punctuation', (t) => {
  const customList = ['Tipo,', 'ÉÉ?!', 'CustomFiller'];
  assert.equal(FillerDetector.isFillerWord('tipo', customList), true);
  assert.equal(FillerDetector.isFillerWord('éé', customList), true);
  assert.equal(FillerDetector.isFillerWord('customfiller', customList), true);
  assert.equal(FillerDetector.isFillerWord('outra', customList), false);
});

// ============================================================
// Area 5: Incremental Merge Word Insertion Order & Overlaps
// ============================================================

test('Tier 5 - IncrementalMerge: Strict ascending timestamp ordering with overlapping insertions', (t) => {
  const existing = [
    { id: 'w1', text: 'primeiro', start: 0.0, end: 1.0 },
    { id: 'w3', text: 'terceiro', start: 3.0, end: 4.0 }
  ];

  const newWords = [
    { id: 'w2', text: 'segundo', start: 1.5, end: 2.5 },
    { id: 'w0', text: 'zero', start: -0.5, end: 0.0 },
    { id: 'w4', text: 'quarto', start: 4.5, end: 5.0 },
    { id: 'w2_overlap', text: 'intercalado', start: 2.0, end: 2.8 }
  ];

  const merged = IncrementalMerge.mergeNewSegments(existing, newWords);

  assert.equal(merged.length, 6);

  // Check strict ascending sort order by start timestamp
  for (let i = 0; i < merged.length - 1; i++) {
    assert.ok(
      merged[i].start <= merged[i + 1].start,
      `Word at index ${i} (${merged[i].start}s) must be <= word at index ${i+1} (${merged[i+1].start}s)`
    );
  }

  assert.equal(merged[0].id, 'w0');
  assert.equal(merged[1].id, 'w1');
  assert.equal(merged[2].id, 'w2');
  assert.equal(merged[3].id, 'w2_overlap');
  assert.equal(merged[4].id, 'w3');
  assert.equal(merged[5].id, 'w4');
});

test('Tier 5 - IncrementalMerge: Duplicate word & timestamp suppression (<0.05s tolerance)', (t) => {
  const existing = [
    { id: 'w1', text: 'teste', start: 1.000, end: 2.000 }
  ];

  const newWords = [
    // Exact match text and timestamps within 0.05s -> suppressed
    { id: 'w1_dup', text: 'teste', start: 1.010, end: 1.990 },
    // Different text at same timestamp -> preserved
    { id: 'w1_diff', text: 'outro', start: 1.000, end: 2.000 }
  ];

  const merged = IncrementalMerge.mergeNewSegments(existing, newWords);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, 'teste');
  assert.equal(merged[1].text, 'outro');
});

test('Tier 5 - IncrementalMerge: Unsorted and reverse-ordered newWords stream', (t) => {
  const existing = [];
  const reverseWords = [
    { id: 'w3', text: 'tres', start: 3.0, end: 4.0 },
    { id: 'w2', text: 'dois', start: 2.0, end: 3.0 },
    { id: 'w1', text: 'um', start: 1.0, end: 2.0 }
  ];

  const merged = IncrementalMerge.mergeNewSegments(existing, reverseWords);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'w1');
  assert.equal(merged[1].id, 'w2');
  assert.equal(merged[2].id, 'w3');
});

test('Tier 5 - IncrementalMerge: detectTimelineGaps with overlapping existing words', (t) => {
  const existingWords = [
    { id: 'w1', start: 0.0, end: 2.0 },
    { id: 'w2', start: 1.5, end: 3.0 }, // Overlaps w1
    { id: 'w3', start: 5.0, end: 6.0 }
  ];

  const gaps = IncrementalMerge.detectTimelineGaps(10.0, existingWords, { minGapSec: 0.5 });
  assert.ok(gaps.length >= 1);

  // Gap between 3.0 and 5.0
  const midGap = gaps.find(g => Math.abs(g.start - 3.0) < 0.1 && Math.abs(g.end - 5.0) < 0.1);
  assert.ok(midGap, 'Gap between 3.0s and 5.0s must be detected despite overlapping words');

  // Gap between 6.0 and 10.0
  const endGap = gaps.find(g => Math.abs(g.start - 6.0) < 0.1 && Math.abs(g.end - 10.0) < 0.1);
  assert.ok(endGap, 'Gap between 6.0s and 10.0s must be detected at end of timeline');
});
