const test = require('node:test');
const assert = require('node:assert/strict');
const { ConfidenceFilter, DEFAULT_THRESHOLD } = require('../../js/confidence-filter.js');

test('R4 Tier 1: Default confidence threshold evaluation (< 0.7)', (t) => {
  const filter = new ConfidenceFilter();
  assert.equal(filter.threshold, 0.7);

  assert.equal(filter.isLowConfidence(0.5), true);
  assert.equal(filter.isLowConfidence(0.69), true);
  assert.equal(filter.isLowConfidence(0.70), false);
  assert.equal(filter.isLowConfidence(0.95), false);
});

test('R4 Tier 1: Visual class assignment based on confidence', (t) => {
  const filter = new ConfidenceFilter(0.7);

  const wordLow = { id: 'w1', text: 'dúvida', conf: 0.45 };
  const wordHigh = { id: 'w2', text: 'certeza', conf: 0.92 };

  const classifiedLow = filter.classifyWord(wordLow);
  assert.equal(classifiedLow.isLowConfidence, true);
  assert.equal(classifiedLow.visualClass, 'low-confidence-highlight');

  const classifiedHigh = filter.classifyWord(wordHigh);
  assert.equal(classifiedHigh.isLowConfidence, false);
  assert.equal(classifiedHigh.visualClass, 'normal-confidence');
});

test('R4 Tier 1: Custom threshold dynamic reconfiguration', (t) => {
  const filter = new ConfidenceFilter(0.7);

  filter.setCustomThreshold(0.85);
  assert.equal(filter.threshold, 0.85);

  // 0.80 was normal at 0.7, now low confidence at 0.85
  assert.equal(filter.isLowConfidence(0.80), true);

  filter.setCustomThreshold(0.5);
  // 0.60 was low confidence at 0.7, now normal at 0.5
  assert.equal(filter.isLowConfidence(0.60), false);
});

test('R4 Tier 1: Filtering low confidence words from list', (t) => {
  const filter = new ConfidenceFilter(0.7);
  const words = [
    { id: 'w1', text: 'uma', conf: 0.95 },
    { id: 'w2', text: 'palavra', conf: 0.42 },
    { id: 'w3', text: 'confiável', conf: 0.88 },
    { id: 'w4', text: 'suspeita', conf: 0.61 }
  ];

  const lowWords = filter.filterLowConfidenceWords(words);
  assert.equal(lowWords.length, 2);
  assert.deepEqual(
    lowWords.map(w => w.id),
    ['w2', 'w4']
  );
});

test('R4 Tier 1: Process full word list with metadata output', (t) => {
  const filter = new ConfidenceFilter(0.7);
  const words = [
    { id: 'w1', text: 'teste', conf: 0.5 }
  ];

  const processed = filter.processWordList(words);
  assert.equal(processed.length, 1);
  assert.equal(processed[0].visualClass, 'low-confidence-highlight');
  assert.equal(processed[0].conf, 0.5);
});
