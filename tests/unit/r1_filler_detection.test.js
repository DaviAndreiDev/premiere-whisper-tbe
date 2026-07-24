const test = require('node:test');
const assert = require('node:assert/strict');
const FillerDetector = require('../../js/filler-detector.js');

test('R1 Tier 1: Portuguese filler word detection', (t) => {
  const words = [
    { id: 'w1', text: 'Então', start: 0.0, end: 0.5, conf: 0.9 },
    { id: 'w2', text: 'éé', start: 0.6, end: 1.0, conf: 0.8 },
    { id: 'w3', text: 'nós', start: 1.1, end: 1.4, conf: 0.95 },
    { id: 'w4', text: 'tipo', start: 1.5, end: 1.8, conf: 0.85 },
    { id: 'w5', text: 'vamos', start: 1.9, end: 2.3, conf: 0.99 },
    { id: 'w6', text: 'né?', start: 2.4, end: 2.7, conf: 0.75 },
    { id: 'w7', text: 'editar', start: 2.8, end: 3.2, conf: 0.98 }
  ];

  const detected = FillerDetector.detectFillers(words);
  assert.equal(detected.length, 4);
  assert.deepEqual(
    detected.map(d => d.fillerToken),
    ['então', 'éé', 'tipo', 'né']
  );
});

test('R1 Tier 1: Punctuation stripping in filler detection', (t) => {
  assert.equal(FillerDetector.isFillerWord('tipo,'), true);
  assert.equal(FillerDetector.isFillerWord('né?!'), true);
  assert.equal(FillerDetector.isFillerWord('...éé...'), true);
  assert.equal(FillerDetector.isFillerWord('hum;'), true);
  assert.equal(FillerDetector.isFillerWord('normalWord'), false);
});

test('R1 Tier 1: Reverse chronological order of batch ripple delete ranges', (t) => {
  const fillers = [
    { word: { id: 'w1', start: 1.0, end: 1.5 } },
    { word: { id: 'w2', start: 5.0, end: 5.4 } },
    { word: { id: 'w3', start: 3.2, end: 3.8 } }
  ];

  const ranges = FillerDetector.getBatchRippleDeleteRanges(fillers);
  assert.equal(ranges.length, 3);
  // Verify strictly descending start timestamps
  assert.ok(ranges[0].start > ranges[1].start);
  assert.ok(ranges[1].start > ranges[2].start);
  assert.equal(ranges[0].originalStart, 5.0);
  assert.equal(ranges[1].originalStart, 3.2);
  assert.equal(ranges[2].originalStart, 1.0);
});

test('R1 Tier 1: Contiguous and overlapping range merging during batch calc', (t) => {
  const fillers = [
    { word: { id: 'w1', start: 2.0, end: 2.5 } },
    { word: { id: 'w2', start: 2.5, end: 3.0 } }, // contiguous
    { word: { id: 'w3', start: 8.0, end: 8.5 } }
  ];

  const ranges = FillerDetector.getBatchRippleDeleteRanges(fillers);
  assert.equal(ranges.length, 2);
  // Order: 8.0-8.5 first, then merged 2.0-3.0 second
  assert.equal(ranges[0].start, 8.0);
  assert.equal(ranges[1].start, 2.0);
  assert.equal(ranges[1].end, 3.0);
  assert.deepEqual(ranges[1].wordIds, ['w1', 'w2']);
});

test('R1 Tier 1: Downstream word alignment shift after ripple delete', (t) => {
  const words = [
    { id: 'w1', text: 'olá', start: 0.0, end: 0.5 },
    { id: 'w2', text: 'tipo', start: 0.6, end: 1.0 }, // range [0.6, 1.0] duration 0.4s
    { id: 'w3', text: 'mundo', start: 1.5, end: 2.0 }
  ];

  const updated = FillerDetector.preserveAlignmentAfterRipple(words, 0.6, 1.0);
  assert.equal(updated.length, 2);
  assert.equal(updated[0].id, 'w1');
  assert.equal(updated[0].start, 0.0);
  assert.equal(updated[1].id, 'w3');
  // 1.5 - 0.4 = 1.1, 2.0 - 0.4 = 1.6
  assert.equal(updated[1].start.toFixed(2), '1.10');
  assert.equal(updated[1].end.toFixed(2), '1.60');
});

test('R1 Tier 1: Custom filler list support', (t) => {
  const words = [
    { id: 'w1', text: 'like', start: 0.0, end: 0.5 },
    { id: 'w2', text: 'you', start: 0.6, end: 0.9 },
    { id: 'w3', text: 'know', start: 1.0, end: 1.3 }
  ];
  const custom = ['like', 'you know'];
  const detected = FillerDetector.detectFillers(words, { customFillers: custom });
  assert.equal(detected.length, 1);
  assert.equal(detected[0].word.text, 'like');
});
