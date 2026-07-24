const FillerDetector = require('../../js/filler-detector.js');

let passedTests = 0;
let failedTests = 0;
const results = [];

function assert(condition, message, details = '') {
  if (condition) {
    passedTests++;
    results.push({ status: 'PASS', message, details });
  } else {
    failedTests++;
    results.push({ status: 'FAIL', message, details });
    console.error(`[FAIL] ${message} ${details ? '(' + details + ')' : ''}`);
  }
}

console.log('================================================================');
console.log('  R1 FILLER DETECTION & BATCH RIPPLE DELETE STRESS SUITE       ');
console.log('================================================================\n');

// ----------------------------------------------------------------
// Category 1: All Filler Transcript
// ----------------------------------------------------------------
(function testCategory1_AllFillerTranscript() {
  const words = [
    { id: 'w1', text: 'éé', start: 0.0, end: 0.5 },
    { id: 'w2', text: 'tipo', start: 0.6, end: 1.0 },
    { id: 'w3', text: 'né', start: 1.1, end: 1.5 },
    { id: 'w4', text: 'hum', start: 1.6, end: 2.0 },
    { id: 'w5', text: 'ah', start: 2.1, end: 2.5 }
  ];

  const detected = FillerDetector.detectFillers(words);
  assert(detected.length === 5, 'Cat 1: All filler transcript detected 5/5 fillers', `Detected ${detected.length}`);

  const ranges = FillerDetector.getBatchRippleDeleteRanges(detected);
  assert(ranges.length === 5, 'Cat 1: 5 separated unpadded ranges generated', `Ranges count ${ranges.length}`);

  // With 100ms padding, gaps [0.5-0.6], [1.0-1.1], [1.5-1.6], [2.0-2.1] are bridged
  const paddedRanges = FillerDetector.getBatchRippleDeleteRanges(detected, 100);
  assert(paddedRanges.length === 1, 'Cat 1: 100ms padding merges all contiguous/near fillers into 1 range', `Merged ranges: ${paddedRanges.length}`);
  assert(paddedRanges[0].start === 0.0, 'Cat 1: Merged start clamped at 0.0', `Start: ${paddedRanges[0].start}`);
  assert(paddedRanges[0].end === 2.6, 'Cat 1: Merged end extended to 2.6s', `End: ${paddedRanges[0].end}`);

  const aligned = FillerDetector.preserveAlignmentAfterRipple(words, paddedRanges[0].start, paddedRanges[0].end);
  assert(aligned.length === 0, 'Cat 1: Full transcript deletion leaves 0 remaining words', `Remaining: ${aligned.length}`);
})();

// ----------------------------------------------------------------
// Category 2: Contiguous Fillers "éé tipo né"
// ----------------------------------------------------------------
(function testCategory2_ContiguousFillers() {
  const words = [
    { id: 'w1', text: 'olá', start: 0.0, end: 0.5 },
    { id: 'w2', text: 'éé', start: 0.5, end: 0.8 },
    { id: 'w3', text: 'tipo', start: 0.8, end: 1.2 },
    { id: 'w4', text: 'né', start: 1.2, end: 1.5 },
    { id: 'w5', text: 'pessoal', start: 1.6, end: 2.2 }
  ];

  const detected = FillerDetector.detectFillers(words);
  assert(detected.length === 3, 'Cat 2: Detected 3 contiguous fillers', `Detected ${detected.length}`);
  assert(detected.map(d => d.fillerToken).join(' ') === 'éé tipo né', 'Cat 2: Matched tokens "éé tipo né"');

  const ranges = FillerDetector.getBatchRippleDeleteRanges(detected);
  assert(ranges.length === 1, 'Cat 2: Contiguous ranges merged into 1 deletion range', `Ranges: ${ranges.length}`);
  assert(ranges[0].start === 0.5 && ranges[0].end === 1.5, 'Cat 2: Range boundaries exact [0.5, 1.5]', `Range: [${ranges[0].start}, ${ranges[0].end}]`);
  assert(ranges[0].wordIds.length === 3, 'Cat 2: Word IDs correctly tracked in merged range', `IDs: ${ranges[0].wordIds.join(',')}`);

  const updated = FillerDetector.preserveAlignmentAfterRipple(words, ranges[0].start, ranges[0].end);
  assert(updated.length === 2, 'Cat 2: Remaining non-filler words count is 2', `Count: ${updated.length}`);
  assert(updated[0].text === 'olá' && updated[0].start === 0.0, 'Cat 2: Upstream word unchanged');
  assert(updated[1].text === 'pessoal' && updated[1].start.toFixed(1) === '0.6', 'Cat 2: Downstream word shifted by -1.0s (1.6 -> 0.6)');
})();

// ----------------------------------------------------------------
// Category 3: Special Characters & Unicode
// ----------------------------------------------------------------
(function testCategory3_SpecialCharacters() {
  const tests = [
    { input: '!!!éé???', exp: true, desc: 'Heavy punctuation' },
    { input: ' (tipo) ', exp: true, desc: 'Whitespace & parentheses' },
    { input: '«né»', exp: true, desc: 'Guillemets' },
    { input: '"hum"', exp: true, desc: 'Double quotes' },
    { input: '...ah...', exp: true, desc: 'Ellipsis' },
    { input: 'tá!', exp: true, desc: 'Exclamation' },
    { input: 'bom,', exp: true, desc: 'Comma' },
    { input: 'viu;', exp: true, desc: 'Semicolon' },
    { input: 'éé\n', exp: true, desc: 'Newline character' },
    { input: '\ttipo\t', exp: true, desc: 'Tab character' },
    { input: 'ÉÉ', exp: true, desc: 'Uppercase accented ÉÉ' },
    { input: 'TIPO', exp: true, desc: 'Uppercase TIPO' },
    { input: 'éé™', exp: false, desc: 'Trademark symbol ™ (unstripped symbol)' },
    { input: '#éé', exp: false, desc: 'Hashtag symbol # (unstripped symbol)' },
    { input: '@tipo', exp: false, desc: 'At sign @ (unstripped symbol)' },
    { input: 'éé-tipo', exp: false, desc: 'Hyphenated compound word' }
  ];

  tests.forEach(({ input, exp, desc }) => {
    const res = FillerDetector.isFillerWord(input);
    assert(res === exp, `Cat 3: ${desc} ['${input.replace(/\n/g, '\\n').replace(/\t/g, '\\t')}']`, `expected ${exp}, got ${res}`);
  });
})();

// ----------------------------------------------------------------
// Category 4: Empty String & Edge/Malformed Inputs
// ----------------------------------------------------------------
(function testCategory4_EmptyAndMalformed() {
  assert(FillerDetector.normalizeText('') === '', 'Cat 4: Empty string normalizes to empty');
  assert(FillerDetector.normalizeText(null) === '', 'Cat 4: null normalizes to empty');
  assert(FillerDetector.normalizeText(undefined) === '', 'Cat 4: undefined normalizes to empty');
  assert(FillerDetector.normalizeText('   ') === '', 'Cat 4: Whitespace normalizes to empty');

  assert(FillerDetector.isFillerWord('') === false, 'Cat 4: Empty string is not filler');
  assert(FillerDetector.isFillerWord(null) === false, 'Cat 4: null is not filler');
  assert(FillerDetector.isFillerWord(undefined) === false, 'Cat 4: undefined is not filler');

  assert(FillerDetector.detectFillers([]).length === 0, 'Cat 4: Empty array yields 0 fillers');
  assert(FillerDetector.detectFillers(null).length === 0, `Cat 4: null array yields 0 fillers`);
  assert(FillerDetector.detectFillers([{ text: '', start: 0, end: 1 }]).length === 0, 'Cat 4: Word with empty text yields 0 fillers');

  assert(FillerDetector.getBatchRippleDeleteRanges([]).length === 0, 'Cat 4: Empty ranges for empty fillers');
  assert(FillerDetector.getBatchRippleDeleteRanges(null).length === 0, 'Cat 4: Empty ranges for null fillers');

  assert(FillerDetector.preserveAlignmentAfterRipple([], 0, 1).length === 0, 'Cat 4: Alignment on empty array yields empty');
})();

// ----------------------------------------------------------------
// Category 5: Single Word Transcript
// ----------------------------------------------------------------
(function testCategory5_SingleWord() {
  // Single filler word
  const singleFiller = [{ id: 'w1', text: 'éé', start: 1.0, end: 1.5 }];
  const detFiller = FillerDetector.detectFillers(singleFiller);
  assert(detFiller.length === 1, 'Cat 5: Single filler word detected');
  const rangesFiller = FillerDetector.getBatchRippleDeleteRanges(detFiller);
  assert(rangesFiller.length === 1 && rangesFiller[0].start === 1.0 && rangesFiller[0].end === 1.5, 'Cat 5: Single filler range exact');

  // Single non-filler word
  const singleNonFiller = [{ id: 'w1', text: 'vídeo', start: 1.0, end: 1.5 }];
  const detNonFiller = FillerDetector.detectFillers(singleNonFiller);
  assert(detNonFiller.length === 0, 'Cat 5: Single non-filler word not detected');
})();

// ----------------------------------------------------------------
// Category 6: Accented vs Unaccented Filler Variations (Behavioral Observation)
// ----------------------------------------------------------------
(function testCategory6_Accents() {
  assert(FillerDetector.isFillerWord('né') === true, 'Cat 6: Accented "né" detected');
  assert(FillerDetector.isFillerWord('ne') === false, 'Cat 6: Unaccented "ne" NOT detected (strict dictionary)');

  assert(FillerDetector.isFillerWord('então') === true, 'Cat 6: Accented "então" detected');
  assert(FillerDetector.isFillerWord('entao') === false, 'Cat 6: Unaccented "entao" NOT detected (strict dictionary)');

  assert(FillerDetector.isFillerWord('tá') === true, 'Cat 6: Accented "tá" detected');
  assert(FillerDetector.isFillerWord('ta') === false, 'Cat 6: Unaccented "ta" NOT detected (strict dictionary)');
})();

// ----------------------------------------------------------------
// Category 7: Multi-Word Tokenization & Dictionary Analysis
// ----------------------------------------------------------------
(function testCategory7_MultiWord() {
  // Single segment object with multi-word "ou seja"
  const multiWordToken = [{ id: 'w1', text: 'ou seja', start: 0, end: 1 }];
  const detMulti = FillerDetector.detectFillers(multiWordToken);
  assert(detMulti.length === 1, 'Cat 7: Single token containing "ou seja" detected');

  // Individual tokens ["ou", "seja"]
  const splitTokens = [
    { id: 'w1', text: 'ou', start: 0, end: 0.3 },
    { id: 'w2', text: 'seja', start: 0.3, end: 0.6 }
  ];
  const detSplit = FillerDetector.detectFillers(splitTokens);
  assert(detSplit.length === 0, 'Cat 7: Word-level split tokens ["ou", "seja"] NOT detected individually (expected per design)');
})();

// ----------------------------------------------------------------
// Category 8: Ordering & Reverse Chronological Verification
// ----------------------------------------------------------------
(function testCategory8_ReverseChronologicalOrder() {
  const fillers = [
    { word: { id: 'w1', start: 1.0, end: 1.5 } },
    { word: { id: 'w2', start: 10.0, end: 10.5 } },
    { word: { id: 'w3', start: 4.0, end: 4.5 } },
    { word: { id: 'w4', start: 7.0, end: 7.5 } }
  ];

  const ranges = FillerDetector.getBatchRippleDeleteRanges(fillers);
  assert(ranges.length === 4, 'Cat 8: Generated 4 ranges');
  
  const startTimes = ranges.map(r => r.start);
  const isStrictlyDescending = startTimes.every((val, i) => i === 0 || val < startTimes[i - 1]);
  assert(isStrictlyDescending, 'Cat 8: Batch ripple ranges strictly sorted descending by start time', `Order: ${startTimes.join(' -> ')}`);
})();

// ----------------------------------------------------------------
// Category 9: Boundary Overlap & Partial Clipping in Alignment
// ----------------------------------------------------------------
(function testCategory9_BoundaryOverlap() {
  const words = [
    { id: 'w1', text: 'início', start: 0.0, end: 1.0 },
    { id: 'w2', text: 'sobreposto', start: 0.8, end: 1.6 }, // mid is 1.2
    { id: 'w3', text: 'final', start: 2.0, end: 3.0 }
  ];

  // Cut range [1.0, 1.5] (mid of w2 is 1.2, inside cut range)
  const updated = FillerDetector.preserveAlignmentAfterRipple(words, 1.0, 1.5);
  assert(updated.length === 2, 'Cat 9: Word w2 deleted because midpoint 1.2 is inside range [1.0, 1.5]', `Remaining: ${updated.length}`);
  assert(updated[1].id === 'w3' && updated[1].start.toFixed(1) === '1.5', 'Cat 9: Word w3 shifted from 2.0 to 1.5 (-0.5s)');
})();

// ----------------------------------------------------------------
// Category 10: High Load / Scalability Stress Test (10,000 words)
// ----------------------------------------------------------------
(function testCategory10_ScalabilityStress() {
  const words = [];
  const total = 10000;
  for (let i = 0; i < total; i++) {
    const isFiller = (i % 4 === 0); // 2500 fillers
    words.push({
      id: `w_${i}`,
      text: isFiller ? (i % 2 === 0 ? 'éé' : 'tipo') : `palavra_${i}`,
      start: i * 0.2,
      end: i * 0.2 + 0.15
    });
  }

  const t0 = Date.now();
  const detected = FillerDetector.detectFillers(words);
  const ranges = FillerDetector.getBatchRippleDeleteRanges(detected, 50); // 50ms padding
  const t1 = Date.now();
  const dur = t1 - t0;

  assert(detected.length === 2500, 'Cat 10: Detected 2500/2500 fillers in 10,000 word transcript', `Got ${detected.length}`);
  assert(dur < 100, 'Cat 10: Processed 10k words & calculated batch ranges in under 100ms', `Took ${dur}ms`);
})();

console.log('================================================================');
console.log(`STRESS SUITE RESULTS: ${passedTests} passed, ${failedTests} failed`);
console.log('================================================================\n');

if (failedTests > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
