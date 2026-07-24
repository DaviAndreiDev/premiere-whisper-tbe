const assert = require('node:assert/strict');
const UndoRedoManager = require('../../js/undo-redo-manager.js');
const { ConfidenceFilter, DEFAULT_THRESHOLD } = require('../../js/confidence-filter.js');

let transcriptCoreLoadError = null;
try {
  require('../../js/transcript-core.js');
} catch (e) {
  transcriptCoreLoadError = e;
}

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
const failures = [];

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  ✓ PASS: ${name}`);
  } catch (err) {
    failedTests++;
    failures.push({ name, error: err });
    console.log(`  ✗ FAIL: ${name}`);
    console.log(`    ${err.message}`);
  }
}

console.log('===============================================================');
console.log('  MILESTONE 3 EMPIRICAL STRESS TEST HARNESS (R2 & R4)          ');
console.log('===============================================================');

if (transcriptCoreLoadError) {
  console.log(`\n⚠️ CRITICAL FINDING: transcript-core.js failed to load due to module export bug:`);
  console.log(`   ${transcriptCoreLoadError.message}`);
}

// -----------------------------------------------------------------------------
// R2: UNDO / REDO STACK STRESS TESTS
// -----------------------------------------------------------------------------
console.log('\n--- Category 1: R2 Undo/Redo Deep Copy Immutability ---');

runTest('R2.1: Mutating original state after pushState does not alter history', () => {
  const mgr = new UndoRedoManager();
  const state = {
    docId: 'doc_1',
    words: [
      { id: 'w1', text: 'hello', conf: 0.9, extra: { tags: ['a', 'b'] } },
      { id: 'w2', text: 'world', conf: 0.8, extra: { tags: ['c'] } }
    ],
    metadata: { author: 'Alice', count: 2 }
  };

  mgr.pushState(state);

  // Mutate original state extensively
  state.words[0].text = 'MUTATED';
  state.words[0].extra.tags.push('MUTATED_TAG');
  state.words.push({ id: 'w3', text: 'added' });
  state.metadata.author = 'Bob';

  const restored = mgr.undo({ docId: 'doc_1_modified' });
  assert.equal(restored.words[0].text, 'hello');
  assert.deepEqual(restored.words[0].extra.tags, ['a', 'b']);
  assert.equal(restored.words.length, 2);
  assert.equal(restored.metadata.author, 'Alice');
});

runTest('R2.2: Mutating restored state from undo() does not affect redo() or internal stack', () => {
  const mgr = new UndoRedoManager();
  const state1 = { step: 1, items: [{ a: 1 }] };
  const state2 = { step: 2, items: [{ a: 2 }] };

  mgr.pushState(state1);

  const undone = mgr.undo(state2);
  assert.equal(undone.step, 1);

  // Mutate returned undone object
  undone.items[0].a = 999;
  undone.step = 999;

  // Redo back to state 2
  const redone = mgr.redo({ step: 1, items: [{ a: 1 }] });
  assert.equal(redone.step, 2);
  assert.equal(redone.items[0].a, 2);

  // Undo back to state 1 again to verify internal undoStack was not corrupted
  const undoneAgain = mgr.undo(redone);
  assert.equal(undoneAgain.step, 1);
  assert.equal(undoneAgain.items[0].a, 1);
});

runTest('R2.3: Mutating state returned by redo() does not corrupt undo history', () => {
  const mgr = new UndoRedoManager();
  mgr.pushState({ v: 1, arr: [10] });
  mgr.undo({ v: 2, arr: [20] });

  const redone = mgr.redo({ v: 1, arr: [10] });
  redone.arr.push(99);

  const undone = mgr.undo(redone);
  assert.deepEqual(undone.arr, [10]);
});

runTest('R2.4: Deep copy handles arrays, nulls, empty objects, and primitive state', () => {
  const mgr = new UndoRedoManager();
  const complexState = {
    nullVal: null,
    emptyArr: [],
    emptyObj: {},
    num: 0,
    bool: false,
    str: '',
    nested: { a: { b: { c: [null, undefined, 42] } } }
  };

  mgr.pushState(complexState);
  const undone = mgr.undo({ current: true });
  assert.equal(undone.nullVal, null);
  assert.equal(undone.num, 0);
  assert.equal(undone.bool, false);
  assert.equal(undone.str, '');
  assert.deepEqual(undone.emptyArr, []);
  assert.deepEqual(undone.emptyObj, {});
  // JSON stringify converts undefined inside array to null
  assert.equal(undone.nested.a.b.c[2], 42);
});


console.log('\n--- Category 2: R2 Rapid Undo/Redo Cycles & Edge Cases ---');

runTest('R2.5: 10,000 sequential push, undo, redo operations', () => {
  const mgr = new UndoRedoManager({ maxStackSize: 100 });
  const start = Date.now();

  for (let i = 0; i < 5000; i++) {
    mgr.pushState({ iter: i, text: `state_${i}` });
  }

  assert.equal(mgr.getStackSizes().undo, 100);

  for (let i = 0; i < 50; i++) {
    const prev = mgr.undo({ iter: 5000 });
    assert.ok(prev);
  }

  for (let i = 0; i < 50; i++) {
    const next = mgr.redo({ iter: 4950 + i });
    assert.ok(next);
  }

  const duration = Date.now() - start;
  assert.ok(duration < 2000, `Execution took ${duration}ms, expected < 2000ms`);
});

runTest('R2.6: Underflow undo calls when stack is empty', () => {
  const mgr = new UndoRedoManager();
  assert.equal(mgr.canUndo(), false);
  assert.equal(mgr.undo(), null);
  assert.equal(mgr.undo({ state: 1 }), null);
  assert.equal(mgr.undo(null), null);
  assert.equal(mgr.getStackSizes().undo, 0);
});

runTest('R2.7: Overflow redo calls when stack is empty', () => {
  const mgr = new UndoRedoManager();
  assert.equal(mgr.canRedo(), false);
  assert.equal(mgr.redo(), null);
  assert.equal(mgr.redo({ state: 1 }), null);
  assert.equal(mgr.redo(null), null);
  assert.equal(mgr.getStackSizes().redo, 0);
});

runTest('R2.8: Pushing null or undefined state does not crash or corrupt stack', () => {
  const mgr = new UndoRedoManager();
  mgr.pushState({ v: 1 });
  mgr.pushState(null);
  mgr.pushState(undefined);

  assert.equal(mgr.getStackSizes().undo, 1);
  const undone = mgr.undo({ v: 2 });
  assert.equal(undone.v, 1);
});

runTest('R2.9: Rapid keyboard shortcut permutations and case sensitivity', () => {
  const mgr = new UndoRedoManager();
  const stateInitial = { text: 'initial' };
  const stateEdit1 = { text: 'edit1' };

  mgr.pushState(stateInitial);

  // Ctrl+Z triggers undo
  const undone1 = mgr.handleShortcut('ctrl+z', stateEdit1);
  assert.deepEqual(undone1, stateInitial);

  // Ctrl+Y triggers redo
  const redone1 = mgr.handleShortcut('CTRL+Y', undone1);
  assert.deepEqual(redone1, stateEdit1);

  // Cmd+Z triggers undo
  const undone2 = mgr.handleShortcut(' cmd+z ', redone1);
  assert.deepEqual(undone2, stateInitial);

  // Ctrl+Shift+Z triggers redo
  const redone2 = mgr.handleShortcut('Ctrl + Shift + Z', undone2);
  assert.deepEqual(redone2, stateEdit1);

  // Invalid shortcuts
  assert.equal(mgr.handleShortcut('ctrl+a', stateEdit1), null);
  assert.equal(mgr.handleShortcut('alt+z', stateEdit1), null);
  assert.equal(mgr.handleShortcut('', stateEdit1), null);
  assert.equal(mgr.handleShortcut(null, stateEdit1), null);
  assert.equal(mgr.handleShortcut(undefined, stateEdit1), null);
});


console.log('\n--- Category 3: R2 Maximum Stack Depth & Boundary Conditions ---');

runTest('R2.10: FIFO eviction when maxStackSize is reached (maxStackSize = 50)', () => {
  const mgr = new UndoRedoManager({ maxStackSize: 50 });

  for (let i = 1; i <= 200; i++) {
    mgr.pushState({ id: i });
  }

  const sizes = mgr.getStackSizes();
  assert.equal(sizes.undo, 50);
  assert.equal(sizes.max, 50);

  // Popping should yield items 200, 199, ..., down to 151
  let expectedId = 200;
  let curState = { id: 201 };
  while (mgr.canUndo()) {
    const prev = mgr.undo(curState);
    assert.equal(prev.id, expectedId);
    curState = prev;
    expectedId--;
  }

  assert.equal(expectedId, 150); // State 151 was the last popped (oldest kept)
});

runTest('R2.11: Custom maxStackSize boundary values (1, 0, negative, string, NaN)', () => {
  const mgr1 = new UndoRedoManager({ maxStackSize: 1 });
  mgr1.pushState({ s: 1 });
  mgr1.pushState({ s: 2 });
  assert.equal(mgr1.getStackSizes().undo, 1);
  assert.equal(mgr1.undo({ s: 3 }).s, 2);
  assert.equal(mgr1.canUndo(), false);

  const mgrZero = new UndoRedoManager({ maxStackSize: 0 });
  assert.equal(mgrZero.maxStackSize, 1, 'maxStackSize <= 0 should default/clamp to 1');

  const mgrNeg = new UndoRedoManager({ maxStackSize: -10 });
  assert.equal(mgrNeg.maxStackSize, 1, 'negative maxStackSize should clamp to 1');

  const mgrStr = new UndoRedoManager({ maxStackSize: '10' });
  assert.equal(mgrStr.maxStackSize, 50, 'Non-number maxStackSize should fallback to default 50');

  // EMPIRICAL BUG CHECK: typeof NaN === 'number', but Math.max(1, NaN) returns NaN!
  const mgrNaN = new UndoRedoManager({ maxStackSize: NaN });
  if (Number.isNaN(mgrNaN.maxStackSize)) {
    throw new Error(`[EMPIRICAL BUG DETECTED] maxStackSize is NaN when passed NaN option. Unbounded stack growth defect.`);
  }
});


console.log('\n--- Category 4: R2 State Recovery & Branching Integrity ---');

runTest('R2.12: Branch edit clears redo stack and preserves linear history', () => {
  const mgr = new UndoRedoManager();
  mgr.pushState({ state: 'A' });
  mgr.pushState({ state: 'B' });
  mgr.pushState({ state: 'C' });

  // Undo back to A
  let curr = { state: 'D_draft' };
  curr = mgr.undo(curr); // popped C, curr is C
  curr = mgr.undo(curr); // popped B, curr is B

  assert.equal(mgr.getStackSizes().undo, 1); // contains A
  assert.equal(mgr.getStackSizes().redo, 2); // contains C, B

  // Push new state E (branching edit)
  mgr.pushState({ state: 'E' });

  assert.equal(mgr.canRedo(), false);
  assert.equal(mgr.getStackSizes().redo, 0);
  assert.equal(mgr.getStackSizes().undo, 2); // contains A, E
});

runTest('R2.13: Full transcript doc recovery after complex editing sequence', () => {
  const mgr = new UndoRedoManager();
  const doc0 = {
    words: [
      { id: 'w1', text: 'First', start: 0, end: 1, conf: 0.9 },
      { id: 'w2', text: 'Second', start: 1, end: 2, conf: 0.4 },
      { id: 'w3', text: 'Third', start: 2, end: 3, conf: 0.8 }
    ],
    edits: { deletedWordIds: [], textOverrides: {} }
  };

  // Initial state before edit 1
  mgr.pushState(doc0);

  // Edit 1: override text -> doc1
  const doc1 = JSON.parse(JSON.stringify(doc0));
  doc1.edits.textOverrides['w2'] = 'ModifiedSecond';

  // User performs edit 2: delete w3 -> doc2
  mgr.pushState(doc1); // push state before edit 2
  const doc2 = JSON.parse(JSON.stringify(doc1));
  doc2.words = doc2.words.filter(w => w.id !== 'w3');
  doc2.edits.deletedWordIds.push('w3');

  assert.equal(doc2.words.length, 2);

  // Undo edit 2 (returns doc1)
  const docAfterUndo1 = mgr.undo(doc2);
  assert.equal(docAfterUndo1.words.length, 3);
  assert.equal(docAfterUndo1.edits.textOverrides['w2'], 'ModifiedSecond');

  // Undo edit 1 (returns doc0)
  const docAfterUndo2 = mgr.undo(docAfterUndo1);
  assert.equal(docAfterUndo2.words.length, 3);
  assert.equal(docAfterUndo2.edits.textOverrides['w2'], undefined);

  // Redo edit 1 (returns doc1)
  const docAfterRedo1 = mgr.redo(docAfterUndo2);
  assert.equal(docAfterRedo1.edits.textOverrides['w2'], 'ModifiedSecond');

  // Redo edit 2 (returns doc2)
  const docAfterRedo2 = mgr.redo(docAfterRedo1);
  assert.equal(docAfterRedo2.words.length, 2);
});


// -----------------------------------------------------------------------------
// R4: LOW CONFIDENCE FILTERING STRESS TESTS
// -----------------------------------------------------------------------------
console.log('\n--- Category 5: R4 Confidence Threshold Boundary & Edge Cases ---');

runTest('R4.1: Threshold evaluation exactly at boundary (0.70 vs 0.699999)', () => {
  const filter = new ConfidenceFilter(0.7);

  assert.equal(filter.isLowConfidence(0.699999), true);
  assert.equal(filter.isLowConfidence(0.700000), false);
  assert.equal(filter.isLowConfidence(0.700001), false);
});

runTest('R4.2: Extremum thresholds (0.0 and 1.0)', () => {
  const filter0 = new ConfidenceFilter(0.0);
  assert.equal(filter0.isLowConfidence(0.0), false, '0.0 < 0.0 is false');
  assert.equal(filter0.isLowConfidence(-0.01), true, 'negative conf is < 0.0');

  const filter1 = new ConfidenceFilter(1.0);
  assert.equal(filter1.isLowConfidence(0.999), true);
  assert.equal(filter1.isLowConfidence(1.0), false, '1.0 < 1.0 is false');
});

runTest('R4.3: Missing, null, undefined, NaN, and malformed confidence values', () => {
  const filter = new ConfidenceFilter(0.7);

  assert.equal(filter.isLowConfidence(null), true);
  assert.equal(filter.isLowConfidence(undefined), true);
  assert.equal(filter.isLowConfidence(NaN), true);
  assert.equal(filter.isLowConfidence('invalid'), true);
  assert.equal(filter.isLowConfidence({}), true);
  assert.equal(filter.isLowConfidence([]), true);
});

runTest('R4.4: Dynamic threshold updates with invalid inputs (setCustomThreshold)', () => {
  const filter = new ConfidenceFilter(0.7);

  // Valid updates
  filter.setCustomThreshold(0.3);
  assert.equal(filter.threshold, 0.3);

  // Clamping test
  filter.setCustomThreshold(-0.5);
  assert.equal(filter.threshold, 0.0);

  filter.setCustomThreshold(1.5);
  assert.equal(filter.threshold, 1.0);

  // Invalid updates (should retain current threshold 1.0)
  filter.setCustomThreshold(NaN);
  assert.equal(filter.threshold, 1.0);

  filter.setCustomThreshold('0.5');
  assert.equal(filter.threshold, 1.0);

  filter.setCustomThreshold(null);
  assert.equal(filter.threshold, 1.0);

  filter.setCustomThreshold(undefined);
  assert.equal(filter.threshold, 1.0);
});

runTest('R4.5: Override threshold parameter per-call without mutating instance threshold', () => {
  const filter = new ConfidenceFilter(0.7);

  assert.equal(filter.isLowConfidence(0.5, 0.4), false);
  assert.equal(filter.isLowConfidence(0.5, 0.6), true);
  assert.equal(filter.threshold, 0.7, 'Instance threshold must remain 0.7');
});


console.log('\n--- Category 6: R4 Classification & Output Immutability ---');

runTest('R4.6: classifyWord handles missing or partial word fields gracefully', () => {
  const filter = new ConfidenceFilter(0.7);

  assert.equal(filter.classifyWord(null), null);
  assert.equal(filter.classifyWord(undefined), null);

  const partialWord = { text: 'somente_texto' };
  const classified = filter.classifyWord(partialWord);
  assert.equal(classified.text, 'somente_texto');
  assert.equal(classified.conf, null);
  assert.equal(classified.isLowConfidence, true);
  assert.equal(classified.visualClass, 'low-confidence-highlight');
});

runTest('R4.7: String confidence numeric conversion in classifyWord', () => {
  const filter = new ConfidenceFilter(0.7);

  const stringConfWord = { id: 'w1', text: 'str', conf: '0.85' };
  const classified = filter.classifyWord(stringConfWord);
  assert.equal(classified.conf, 0.85);
  assert.equal(classified.isLowConfidence, false);
  assert.equal(classified.visualClass, 'normal-confidence');
});

runTest('R4.8: Original word array immutability during filtering and processing', () => {
  const filter = new ConfidenceFilter(0.7);
  const words = [
    { id: 'w1', text: 'alpha', conf: 0.9 },
    { id: 'w2', text: 'beta', conf: 0.3 }
  ];

  const wordsClone = JSON.parse(JSON.stringify(words));

  filter.filterLowConfidenceWords(words);
  filter.processWordList(words);

  assert.deepEqual(words, wordsClone, 'Original words array must not be mutated');
});


console.log('\n--- Category 7: R4 High Volume & Transcript Integration ---');

runTest('R4.9: High volume word list (50,000 words) processing performance & accuracy', () => {
  const filter = new ConfidenceFilter(0.7);
  const largeWords = [];

  for (let i = 0; i < 50000; i++) {
    largeWords.push({
      id: `w_${i}`,
      text: `word_${i}`,
      start: i * 0.5,
      end: i * 0.5 + 0.4,
      conf: (i % 10) / 10.0 // 0.0, 0.1, 0.2, ... 0.9
    });
  }

  const start = Date.now();
  const lowWords = filter.filterLowConfidenceWords(largeWords);
  const processed = filter.processWordList(largeWords);
  const duration = Date.now() - start;

  // 0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6 are low confidence (< 0.7) -> 7 out of 10
  assert.equal(lowWords.length, 35000);
  assert.equal(processed.length, 50000);

  const lowInProcessed = processed.filter(w => w.isLowConfidence);
  assert.equal(lowInProcessed.length, 35000);

  assert.ok(duration < 1500, `50,000 words processed in ${duration}ms (expected < 1500ms)`);
});

runTest('R4.10: Integration with transcript word dataset', () => {
  const filter = new ConfidenceFilter(0.7);
  const words = [
    { id: 'w1', text: 'Alta', start: 0, end: 1, conf: 0.95 },
    { id: 'w2', text: 'Baixa', start: 1, end: 2, conf: 0.40 },
    { id: 'w3', text: 'SemConf', start: 2, end: 3 }
  ];

  const processed = filter.processWordList(words);

  assert.equal(processed[0].visualClass, 'normal-confidence');
  assert.equal(processed[1].visualClass, 'low-confidence-highlight');
  assert.equal(processed[2].visualClass, 'low-confidence-highlight');
});


// -----------------------------------------------------------------------------
// SUMMARY REPORT
// -----------------------------------------------------------------------------
console.log('\n===============================================================');
console.log(`STRESS TEST COMPLETE: ${passedTests}/${totalTests} PASSED (${failedTests} FAILED)`);
console.log('===============================================================');

if (failedTests > 0) {
  console.log('\nFAILED TESTS DETAILS:');
  failures.forEach(f => {
    console.log(`- ${f.name}: ${f.error.message}`);
  });
  process.exit(1);
} else {
  console.log('\nAll empirical stress tests passed successfully!');
  process.exit(0);
}
