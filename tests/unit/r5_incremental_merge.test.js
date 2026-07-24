const test = require('node:test');
const assert = require('node:assert/strict');
const IncrementalMerge = require('../../js/incremental-merge.js');

test('R5 Tier 1: Timeline gap detection identifying untranscribed time spans', (t) => {
  const sequenceDuration = 10.0;
  const existingWords = [
    { id: 'w1', text: 'primeiro', start: 2.0, end: 4.0 },
    { id: 'w2', text: 'segundo', start: 4.2, end: 6.0 }
  ];

  const gaps = IncrementalMerge.detectTimelineGaps(sequenceDuration, existingWords, { minGapSec: 0.5 });
  assert.equal(gaps.length, 2);
  // Gap 1: 0.0 -> 2.0 (duration 2.0)
  assert.equal(gaps[0].start, 0.0);
  assert.equal(gaps[0].end, 2.0);
  // Gap 2: 6.0 -> 10.0 (duration 4.0)
  assert.equal(gaps[1].start, 6.0);
  assert.equal(gaps[1].end, 10.0);
});

test('R5 Tier 1: Snapshot comparison to find untranscribed clips', (t) => {
  const baseline = [
    { id: 'clip1', name: 'Entrevista.mp4', start: 0.0, end: 10.0 }
  ];
  const current = [
    { id: 'clip1', name: 'Entrevista.mp4', start: 0.0, end: 10.0 },
    { id: 'clip2', name: 'B-Roll.mp4', start: 10.0, end: 15.0 }
  ];

  const newClips = IncrementalMerge.compareSnapshot(current, baseline);
  assert.equal(newClips.length, 1);
  assert.equal(newClips[0].id, 'clip2');
});

test('R5 Tier 1: Incremental merge of new transcribed segments into existing word array', (t) => {
  const existingWords = [
    { id: 'w10', text: 'olá', start: 1.0, end: 1.5 },
    { id: 'w30', text: 'fim', start: 8.0, end: 8.5 }
  ];
  const newSegments = [
    { id: 'w20', text: 'meio', start: 4.0, end: 4.5 }
  ];

  const merged = IncrementalMerge.mergeNewSegments(existingWords, newSegments);
  assert.equal(merged.length, 3);
  // Verify strictly sorted by start time: w10 (1.0), w20 (4.0), w30 (8.0)
  assert.equal(merged[0].id, 'w10');
  assert.equal(merged[1].id, 'w20');
  assert.equal(merged[2].id, 'w30');
});

test('R5 Tier 1: Duplicate ID and segment suppression during merge', (t) => {
  const existing = [
    { id: 'w1', text: 'repetido', start: 1.0, end: 1.5 }
  ];
  const incoming = [
    { id: 'w1', text: 'repetido', start: 1.0, end: 1.5 }, // Same ID
    { id: 'w2', text: 'repetido', start: 1.01, end: 1.49 } // Same timestamp/text overlap
  ];

  const merged = IncrementalMerge.mergeNewSegments(existing, incoming);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'w1');
});

test('R5 Tier 1: Completely empty initial transcript gap detection', (t) => {
  const sequenceDuration = 15.0;
  const existingWords = [];

  const gaps = IncrementalMerge.detectTimelineGaps(sequenceDuration, existingWords);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].start, 0.0);
  assert.equal(gaps[0].end, 15.0);
  assert.equal(gaps[0].duration, 15.0);
});
