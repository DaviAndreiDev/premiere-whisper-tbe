/**
 * Test Runner Script for Phase 2 (R1-R5) E2E Test Suite
 * Executes Tiers 1-4 test suites using Node.js built-in test runner.
 */
const { spawn } = require('child_process');
const path = require('path');

const testFiles = [
  { path: 'tests/unit/r1_filler_detection.test.js', name: 'R1 Filler Detection (Tier 1)', tier: 'Tier 1' },
  { path: 'tests/unit/r2_undo_redo_stack.test.js', name: 'R2 Undo/Redo Stack (Tier 1)', tier: 'Tier 1' },
  { path: 'tests/unit/r3_linked_track_selection.test.js', name: 'R3 Linked Track Selection (Tier 1)', tier: 'Tier 1' },
  { path: 'tests/unit/r4_low_confidence_highlighting.test.js', name: 'R4 Low Confidence Highlighting (Tier 1)', tier: 'Tier 1' },
  { path: 'tests/unit/r5_incremental_merge.test.js', name: 'R5 Incremental Merge (Tier 1)', tier: 'Tier 1' },
  { path: 'tests/tier2_boundary_corner.test.js', name: 'Boundary & Corner Cases (Tier 2)', tier: 'Tier 2' },
  { path: 'tests/tier3_cross_feature.test.js', name: 'Cross-Feature Interactions (Tier 3)', tier: 'Tier 3' },
  { path: 'tests/tier4_real_world_scenarios.test.js', name: 'Real-World Scenarios (Tier 4)', tier: 'Tier 4' },
  { path: 'tests/tier5_adversarial_edge_cases.test.js', name: 'Adversarial Edge Cases (Tier 5)', tier: 'Tier 5' },
  { path: 'tests/tier5_adversarial_stress.test.js', name: 'Adversarial Concurrency & Stress (Tier 5)', tier: 'Tier 5' }
];

async function runTestFile(file) {
  return new Promise((resolve) => {
    const fullPath = path.resolve(__dirname, '..', file.path);
    const start = Date.now();

    const proc = spawn(process.execPath, ['--test', fullPath], {
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let output = '';
    let errorOutput = '';

    proc.stdout.on('data', (data) => { output += data.toString(); });
    proc.stderr.on('data', (data) => { errorOutput += data.toString(); });

    proc.on('close', (code) => {
      const duration = Date.now() - start;

      // Count pass / fail markers from node --test output (supports TAP, spec, and node 20+ info output)
      const passInfo = output.match(/ℹ pass (\d+)/);
      const failInfo = output.match(/ℹ fail (\d+)/);
      const testsInfo = output.match(/ℹ tests (\d+)/);

      let passed = 0;
      let failed = 0;
      let total = 0;

      if (passInfo && failInfo && testsInfo) {
        passed = parseInt(passInfo[1], 10);
        failed = parseInt(failInfo[1], 10);
        total = parseInt(testsInfo[1], 10);
      } else {
        const passMatches = (output.match(/✔/g) || []).length;
        const failMatches = (output.match(/✖/g) || []).length;
        passed = passMatches;
        failed = failMatches;
        total = passed + failed;
      }

      resolve({
        file: file.path,
        name: file.name,
        tier: file.tier,
        code,
        passed,
        failed,
        total,
        duration,
        output,
        errorOutput
      });
    });
  });
}

async function main() {
  console.log('===============================================================');
  console.log('  ADOBE PREMIERE PRO WHISPER EXTENSION - PHASE 2 TEST RUNNER  ');
  console.log('===============================================================\n');

  const startTime = Date.now();
  const results = [];
  let grandTotalPassed = 0;
  let grandTotalFailed = 0;
  let grandTotalTests = 0;

  for (const file of testFiles) {
    const res = await runTestFile(file);
    results.push(res);
    grandTotalPassed += res.passed;
    grandTotalFailed += res.failed;
    grandTotalTests += res.total;

    const statusSymbol = res.code === 0 ? '✓ PASS' : '✗ FAIL';
    console.log(`[${statusSymbol}] ${res.name} (${res.passed}/${res.total} passed) - ${res.duration}ms`);
    if (res.code !== 0 && res.errorOutput) {
      console.error(`       Error details: ${res.errorOutput.trim()}`);
    }
  }

  const totalDuration = Date.now() - startTime;

  console.log('\n---------------------------------------------------------------');
  console.log('  TEST RESULTS BREAKDOWN BY TIER');
  console.log('---------------------------------------------------------------');

  const tierSummary = {};
  results.forEach(r => {
    if (!tierSummary[r.tier]) {
      tierSummary[r.tier] = { passed: 0, failed: 0, total: 0 };
    }
    tierSummary[r.tier].passed += r.passed;
    tierSummary[r.tier].failed += r.failed;
    tierSummary[r.tier].total += r.total;
  });

  Object.keys(tierSummary).forEach(tier => {
    const s = tierSummary[tier];
    console.log(`  ${tier.padEnd(10)} : ${s.passed}/${s.total} passed (${s.failed} failed)`);
  });

  console.log('---------------------------------------------------------------');
  console.log(`  TOTAL SUITE STATS : ${grandTotalPassed}/${grandTotalTests} tests passed in ${totalDuration}ms`);
  console.log('===============================================================\n');

  if (grandTotalFailed > 0) {
    console.error('TEST SUITE FAILED!');
    process.exit(1);
  } else {
    console.log('ALL TESTS PASSED SUCCESSFULLY!');
    process.exit(0);
  }
}

main().catch(err => {
  console.error('Test runner execution error:', err);
  process.exit(1);
});
