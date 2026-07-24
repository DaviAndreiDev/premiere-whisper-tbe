const assert = require('node:assert/strict');
const { TrackSelectionManager, MODES } = require('../../js/track-selection.js');
const fs = require('fs');
const path = require('path');

console.log('====================================================');
console.log(' EMPIRICAL STRESS TEST & VERIFICATION - R3 MODULE   ');
console.log('====================================================\n');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
const findings = [];

function runTestCase(name, fn) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`[PASS] Test ${totalTests}: ${name}`);
  } catch (err) {
    failedTests++;
    console.log(`[FAIL] Test ${totalTests}: ${name}`);
    console.log(`       Error: ${err.message}`);
    findings.push({ test: name, error: err.message, stack: err.stack });
  }
}

// ----------------------------------------------------
// 1. Mode Toggling & Mode State Persistence
// ----------------------------------------------------
runTestCase('Default Mode Initialization', () => {
  const mgr = new TrackSelectionManager();
  assert.equal(mgr.mode, MODES.AUDIO_ONLY, 'Default mode must be AUDIO_ONLY');
});

runTestCase('Explicit Initialization - LINKED_AUDIO_VIDEO', () => {
  const mgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  assert.equal(mgr.mode, MODES.LINKED_AUDIO_VIDEO);
});

runTestCase('Explicit Initialization - Invalid Mode Fallback', () => {
  const mgr = new TrackSelectionManager('INVALID_MODE');
  assert.equal(mgr.mode, MODES.AUDIO_ONLY, 'Invalid initial mode should default to AUDIO_ONLY');
});

runTestCase('Mode Setting - Valid & Invalid Values', () => {
  const mgr = new TrackSelectionManager();
  mgr.setMode(MODES.LINKED_AUDIO_VIDEO);
  assert.equal(mgr.mode, MODES.LINKED_AUDIO_VIDEO);

  mgr.setMode('UNKNOWN_MODE');
  assert.equal(mgr.mode, MODES.LINKED_AUDIO_VIDEO, 'Invalid mode in setMode should be ignored');

  mgr.setMode(MODES.AUDIO_ONLY);
  assert.equal(mgr.mode, MODES.AUDIO_ONLY);
});

runTestCase('Rapid Toggle Cycle (1000 iterations)', () => {
  const mgr = new TrackSelectionManager();
  let expectedMode = MODES.AUDIO_ONLY;
  for (let i = 0; i < 1000; i++) {
    expectedMode = (expectedMode === MODES.AUDIO_ONLY) ? MODES.LINKED_AUDIO_VIDEO : MODES.AUDIO_ONLY;
    const res = mgr.toggleLinkedTracks();
    assert.equal(res, expectedMode);
    assert.equal(mgr.mode, expectedMode);
  }
});

// ----------------------------------------------------
// 2. Track Payload JSON Generation & Formatting
// ----------------------------------------------------
runTestCase('Payload Format under AUDIO_ONLY Mode', () => {
  const mgr = new TrackSelectionManager(MODES.AUDIO_ONLY);
  const payload = mgr.createTrackPayload();

  assert.equal(payload.mode, MODES.AUDIO_ONLY);
  assert.equal(payload.includeLinkedVideo, false);
  assert.deepEqual(payload.audioTracks, [1]);
  assert.deepEqual(payload.videoTracks, []);
  assert.deepEqual(payload.targetTrackNames, ['A1']);

  // Check JSON stringifiability
  const jsonStr = JSON.stringify(payload);
  const parsed = JSON.parse(jsonStr);
  assert.deepEqual(parsed, payload);
});

runTestCase('Payload Format under LINKED_AUDIO_VIDEO Mode', () => {
  const mgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const payload = mgr.createTrackPayload();

  assert.equal(payload.mode, MODES.LINKED_AUDIO_VIDEO);
  assert.equal(payload.includeLinkedVideo, true);
  assert.deepEqual(payload.audioTracks, [1]);
  assert.deepEqual(payload.videoTracks, [1]);
  assert.deepEqual(payload.targetTrackNames, ['A1', 'V1']);

  const jsonStr = JSON.stringify(payload);
  const parsed = JSON.parse(jsonStr);
  assert.deepEqual(parsed, payload);
});

runTestCase('Custom Track Selection Options', () => {
  const mgr = new TrackSelectionManager();
  const payload = mgr.createTrackPayload({
    mode: MODES.LINKED_AUDIO_VIDEO,
    audioTracks: [1, 2, 3],
    videoTracks: [1, 2]
  });

  assert.equal(payload.mode, MODES.LINKED_AUDIO_VIDEO);
  assert.equal(payload.includeLinkedVideo, true);
  assert.deepEqual(payload.audioTracks, [1, 2, 3]);
  assert.deepEqual(payload.videoTracks, [1, 2]);
});

runTestCase('Payload with empty track arrays fallback behavior', () => {
  const mgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const payload = mgr.createTrackPayload({
    audioTracks: [],
    videoTracks: []
  });

  // Note: Empty array [] is falsy in options check (Array.isArray(options.audioTracks) && options.audioTracks.length)
  // so it falls back to default [1]
  assert.deepEqual(payload.audioTracks, [1], 'Empty audioTracks should fall back to [1]');
  assert.deepEqual(payload.videoTracks, [1], 'Empty videoTracks in LINKED mode should fall back to [1]');
});

runTestCase('Payload targetTrackNames mismatch with multi-track selections', () => {
  const mgr = new TrackSelectionManager();
  const payload = mgr.createTrackPayload({
    mode: MODES.LINKED_AUDIO_VIDEO,
    audioTracks: [1, 2],
    videoTracks: [2, 3]
  });

  // Observe targetTrackNames output
  assert.deepEqual(payload.targetTrackNames, ['A1', 'V1']);
  // Note: targetTrackNames remains ['A1', 'V1'] regardless of audioTracks/videoTracks indices!
});

// ----------------------------------------------------
// 3. ExtendScript Parameter Formatting & Serialization
// ----------------------------------------------------
runTestCase('ExtendScript Parameter Formatting - Normal Case', () => {
  const mgr = new TrackSelectionManager(MODES.AUDIO_ONLY);
  const formatted = mgr.formatExtendScriptParams(10.5, 15.2, 50, 'out');

  assert.equal(formatted.functionName, 'rippleDeleteRangeExt');
  assert.equal(formatted.args.length, 5);
  assert.equal(formatted.args[0], '10.500');
  assert.equal(formatted.args[1], '15.200');
  assert.equal(formatted.args[2], '50');
  assert.equal(formatted.args[3], 'out');

  const payloadObj = JSON.parse(formatted.args[4]);
  assert.equal(payloadObj.mode, MODES.AUDIO_ONLY);
  assert.equal(payloadObj.includeLinkedVideo, false);
});

runTestCase('ExtendScript Parameter Formatting - Zero and Null numeric values', () => {
  const mgr = new TrackSelectionManager(MODES.AUDIO_ONLY);
  const formatted = mgr.formatExtendScriptParams(0, 0, 0, null);

  assert.equal(formatted.args[0], '0.000');
  assert.equal(formatted.args[1], '0.000');
  assert.equal(formatted.args[2], '0');
  assert.equal(formatted.args[3], 'in', 'null snapMode should default to "in"');
});

runTestCase('ExtendScript Serialized Call Double Serialization Check', () => {
  const mgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const formatted = mgr.formatExtendScriptParams(1.0, 2.0, 10, 'in');

  // Verify serializedCall string
  assert.ok(formatted.serializedCall.startsWith('rippleDeleteRangeExt('));
  assert.ok(formatted.serializedCall.includes('"1.000"'));
  assert.ok(formatted.serializedCall.includes('"2.000"'));
  assert.ok(formatted.serializedCall.includes('"10"'));

  // Test eval safety: simulate ExtendScript evaluating formatted.serializedCall
  // ExtendScript receives the serialized string and executes it as code.
  const mockExtendScriptReceiver = function(s, e, p, snap, trackPayloadJson) {
    return {
      startSecStr: s,
      endSecStr: e,
      paddingMsStr: p,
      snapModeStr: snap,
      trackPayload: (typeof trackPayloadJson === 'string') ? JSON.parse(trackPayloadJson) : trackPayloadJson
    };
  };

  // Construct Function from serialized call body
  const callCode = `return ${formatted.serializedCall.replace('rippleDeleteRangeExt', 'mockExtendScriptReceiver')};`;
  const result = (new Function('mockExtendScriptReceiver', callCode))(mockExtendScriptReceiver);

  assert.equal(result.startSecStr, '1.000');
  assert.equal(result.endSecStr, '2.000');
  assert.equal(result.paddingMsStr, '10');
  assert.equal(result.snapModeStr, 'in');
  assert.equal(result.trackPayload.mode, MODES.LINKED_AUDIO_VIDEO);
  assert.equal(result.trackPayload.includeLinkedVideo, true);
});

// ----------------------------------------------------
// 4. Payload Validation (validateTrackPayload)
// ----------------------------------------------------
runTestCase('Payload Validation - Valid Payloads', () => {
  const mgr = new TrackSelectionManager();
  const payload1 = mgr.createTrackPayload();
  assert.equal(mgr.validateTrackPayload(payload1), true);

  const payload2 = mgr.createTrackPayload({ mode: MODES.LINKED_AUDIO_VIDEO });
  assert.equal(mgr.validateTrackPayload(payload2), true);
});

runTestCase('Payload Validation - Invalid Payloads', () => {
  const mgr = new TrackSelectionManager();
  assert.equal(mgr.validateTrackPayload(null), false);
  assert.equal(mgr.validateTrackPayload(undefined), false);
  assert.equal(mgr.validateTrackPayload('string'), false);
  assert.equal(mgr.validateTrackPayload(123), false);
  assert.equal(mgr.validateTrackPayload({}), false);
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: 'true', audioTracks: [1] }), false);
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: true, audioTracks: '1' }), false);
});

runTestCase('Payload Validation - Weak Validation Defect Check', () => {
  const mgr = new TrackSelectionManager();
  // Malformed videoTracks or invalid mode
  const badPayload = {
    mode: 'INVALID_MODE',
    includeLinkedVideo: true,
    audioTracks: [1],
    videoTracks: "NOT_AN_ARRAY" // Should fail array check if strictly validated
  };
  
  const isValid = mgr.validateTrackPayload(badPayload);
  console.log(`       Notice: validateTrackPayload with bad videoTracks ("NOT_AN_ARRAY") returned: ${isValid}`);
  // We document whether validateTrackPayload checks videoTracks or not
});

// ----------------------------------------------------
// 5. Simulation of ExtendScript track locking logic with types
// ----------------------------------------------------
function simulateExtendScriptTrackLocking(trackPayloadJson, numAudioTracks = 2, numVideoTracks = 2) {
  let trackPayload = null;
  if (trackPayloadJson) {
    try {
      trackPayload = (typeof trackPayloadJson === 'string')
        ? JSON.parse(trackPayloadJson)
        : trackPayloadJson;
    } catch (eP) {}
  }

  const includeLinkedVideo = trackPayload ? !!trackPayload.includeLinkedVideo : false;
  const targetAudioTracks = (trackPayload && Array.isArray(trackPayload.audioTracks)) ? trackPayload.audioTracks : [1];
  const targetVideoTracks = (trackPayload && Array.isArray(trackPayload.videoTracks)) ? trackPayload.videoTracks : (includeLinkedVideo ? [1] : []);

  function arrayContains(arr, val) {
    if (!arr) return false;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] === val) return true;
    }
    return false;
  }

  const videoLocks = [];
  for (let v = 0; v < numVideoTracks; v++) {
    const vTrackNum = v + 1;
    const shouldVUnlocked = includeLinkedVideo && arrayContains(targetVideoTracks, vTrackNum);
    videoLocks.push({ track: vTrackNum, locked: !shouldVUnlocked });
  }

  const audioLocks = [];
  for (let a = 0; a < numAudioTracks; a++) {
    const aTrackNum = a + 1;
    const shouldAUnlocked = arrayContains(targetAudioTracks, aTrackNum);
    audioLocks.push({ track: aTrackNum, locked: !shouldAUnlocked });
  }

  return { videoLocks, audioLocks };
}

runTestCase('ExtendScript Track Locking Simulation - AUDIO_ONLY', () => {
  const mgr = new TrackSelectionManager(MODES.AUDIO_ONLY);
  const payloadStr = JSON.stringify(mgr.createTrackPayload());
  const locks = simulateExtendScriptTrackLocking(payloadStr, 2, 2);

  // Audio track 1 should be unlocked (locked: false), audio track 2 locked (locked: true)
  assert.equal(locks.audioLocks[0].locked, false);
  assert.equal(locks.audioLocks[1].locked, true);

  // Video track 1 & 2 should both be locked (locked: true)
  assert.equal(locks.videoLocks[0].locked, true);
  assert.equal(locks.videoLocks[1].locked, true);
});

runTestCase('ExtendScript Track Locking Simulation - LINKED_AUDIO_VIDEO', () => {
  const mgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const payloadStr = JSON.stringify(mgr.createTrackPayload());
  const locks = simulateExtendScriptTrackLocking(payloadStr, 2, 2);

  // Audio track 1 unlocked, Audio track 2 locked
  assert.equal(locks.audioLocks[0].locked, false);
  assert.equal(locks.audioLocks[1].locked, true);

  // Video track 1 unlocked, Video track 2 locked
  assert.equal(locks.videoLocks[0].locked, false);
  assert.equal(locks.videoLocks[1].locked, true);
});

runTestCase('ExtendScript Track Locking Type Mismatch Check (String vs Number)', () => {
  // If track payload contains string track numbers e.g. audioTracks: ["1"]
  const payloadWithStrings = JSON.stringify({
    mode: MODES.AUDIO_ONLY,
    includeLinkedVideo: false,
    audioTracks: ["1"], // String "1" instead of number 1
    videoTracks: []
  });

  const locks = simulateExtendScriptTrackLocking(payloadWithStrings, 2, 2);
  
  // arrayContains uses strict equality === ("1" === 1 is false)
  // Therefore, audio track 1 remains locked (locked: true) despite being in targetAudioTracks!
  const isAudio1Locked = locks.audioLocks[0].locked;
  console.log(`       Type Mismatch Result: Audio Track 1 locked status when passed as string ["1"]: ${isAudio1Locked}`);
  assert.equal(isAudio1Locked, true, 'Strict equality causes string track numbers to be ignored');
});

console.log('\n====================================================');
console.log(` SUMMARY: ${passedTests}/${totalTests} tests passed (${failedTests} failed)`);
console.log('====================================================\n');
