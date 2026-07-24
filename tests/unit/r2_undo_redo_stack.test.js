const test = require('node:test');
const assert = require('node:assert/strict');
const UndoRedoManager = require('../../js/undo-redo-manager.js');

test('R2 Tier 1: Basic undo and redo workflow', (t) => {
  const mgr = new UndoRedoManager({ maxStackSize: 10 });
  const state1 = { docId: 'doc1', text: 'primeiro' };
  const state2 = { docId: 'doc1', text: 'segundo' };

  mgr.pushState(state1);
  assert.equal(mgr.canUndo(), true);
  assert.equal(mgr.canRedo(), false);

  const restored1 = mgr.undo(state2);
  assert.deepEqual(restored1, state1);
  assert.equal(mgr.canRedo(), true);

  const restored2 = mgr.redo(restored1);
  assert.deepEqual(restored2, state2);
});

test('R2 Tier 1: Deep copy state isolation', (t) => {
  const mgr = new UndoRedoManager();
  const state = { words: [{ id: 'w1', text: 'original' }] };

  mgr.pushState(state);
  // Mutate local state after pushing
  state.words[0].text = 'mutated';

  const restored = mgr.undo({ words: [] });
  assert.equal(restored.words[0].text, 'original');
});

test('R2 Tier 1: Max stack size limit enforcement', (t) => {
  const mgr = new UndoRedoManager({ maxStackSize: 3 });

  mgr.pushState({ step: 1 });
  mgr.pushState({ step: 2 });
  mgr.pushState({ step: 3 });
  mgr.pushState({ step: 4 });

  const sizes = mgr.getStackSizes();
  assert.equal(sizes.undo, 3);

  // First popped should be step 4
  const s3 = mgr.undo({ step: 5 });
  assert.equal(s3.step, 4);
});

test('R2 Tier 1: Redo stack cleared on new mutation push', (t) => {
  const mgr = new UndoRedoManager();

  mgr.pushState({ val: 'A' });
  const prev = mgr.undo({ val: 'B' }); // redo stack has { val: 'B' }
  assert.equal(mgr.canRedo(), true);

  // Perform new action C
  mgr.pushState({ val: 'C' });
  assert.equal(mgr.canRedo(), false);
  assert.equal(mgr.redo({ val: 'C' }), null);
});

test('R2 Tier 1: Keyboard shortcut handling', (t) => {
  const mgr = new UndoRedoManager();
  mgr.pushState({ text: 'v1' });

  const stateCurrent = { text: 'v2' };
  const undoResult = mgr.handleShortcut('Ctrl+Z', stateCurrent);
  assert.deepEqual(undoResult, { text: 'v1' });

  const redoResult1 = mgr.handleShortcut('Ctrl+Y', undoResult);
  assert.deepEqual(redoResult1, { text: 'v2' });

  mgr.undo({ text: 'v2' });
  const redoResult2 = mgr.handleShortcut('Ctrl+Shift+Z', undoResult);
  assert.deepEqual(redoResult2, { text: 'v2' });
});

test('R2 Tier 1: Clear stacks reset', (t) => {
  const mgr = new UndoRedoManager();
  mgr.pushState({ x: 1 });
  mgr.clear();

  assert.equal(mgr.canUndo(), false);
  assert.equal(mgr.canRedo(), false);
  assert.deepEqual(mgr.getStackSizes(), { undo: 0, redo: 0, max: 50 });
});

test('R2 Tier 1: Sanitize maxStackSize against NaN and non-positive numbers', (t) => {
  const mgrNaN = new UndoRedoManager({ maxStackSize: NaN });
  assert.equal(mgrNaN.maxStackSize, 50);

  const mgrZero = new UndoRedoManager({ maxStackSize: 0 });
  assert.equal(mgrZero.maxStackSize, 50);

  const mgrNeg = new UndoRedoManager({ maxStackSize: -10 });
  assert.equal(mgrNeg.maxStackSize, 50);

  const mgrValid = new UndoRedoManager({ maxStackSize: 20 });
  assert.equal(mgrValid.maxStackSize, 20);
});
