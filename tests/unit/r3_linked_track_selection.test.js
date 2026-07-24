const test = require('node:test');
const assert = require('node:assert/strict');
const { TrackSelectionManager, MODES } = require('../../js/track-selection.js');

test('R3 Tier 1: Default track mode is AUDIO_ONLY', (t) => {
  const mgr = new TrackSelectionManager();
  assert.equal(mgr.mode, MODES.AUDIO_ONLY);

  const payload = mgr.createTrackPayload();
  assert.equal(payload.includeLinkedVideo, false);
  assert.deepEqual(payload.audioTracks, [1]);
  assert.deepEqual(payload.videoTracks, []);
  assert.deepEqual(payload.targetTrackNames, ['A1']);
});

test('R3 Tier 1: Mode toggle between Audio Only and Linked Tracks', (t) => {
  const mgr = new TrackSelectionManager();

  const newMode = mgr.toggleLinkedTracks();
  assert.equal(newMode, MODES.LINKED_AUDIO_VIDEO);
  assert.equal(mgr.mode, MODES.LINKED_AUDIO_VIDEO);

  const payload = mgr.createTrackPayload();
  assert.equal(payload.includeLinkedVideo, true);
  assert.deepEqual(payload.audioTracks, [1]);
  assert.deepEqual(payload.videoTracks, [1]);
  assert.deepEqual(payload.targetTrackNames, ['A1', 'V1']);

  mgr.toggleLinkedTracks();
  assert.equal(mgr.mode, MODES.AUDIO_ONLY);
});

test('R3 Tier 1: ExtendScript parameter serialization', (t) => {
  const mgr = new TrackSelectionManager(MODES.LINKED_AUDIO_VIDEO);
  const formatted = mgr.formatExtendScriptParams(1.234, 5.678, 30, 'in');

  assert.equal(formatted.functionName, 'rippleDeleteRangeExt');
  assert.equal(formatted.args[0], '1.234');
  assert.equal(formatted.args[1], '5.678');
  assert.equal(formatted.args[2], '30');
  assert.equal(formatted.args[3], 'in');

  const payloadArg = JSON.parse(formatted.args[4]);
  assert.equal(payloadArg.mode, MODES.LINKED_AUDIO_VIDEO);
  assert.equal(payloadArg.includeLinkedVideo, true);
});

test('R3 Tier 1: Custom track numbers payload configuration', (t) => {
  const mgr = new TrackSelectionManager();
  const customPayload = mgr.createTrackPayload({
    mode: MODES.LINKED_AUDIO_VIDEO,
    audioTracks: [1, 2],
    videoTracks: [1, 3]
  });

  assert.deepEqual(customPayload.audioTracks, [1, 2]);
  assert.deepEqual(customPayload.videoTracks, [1, 3]);
  assert.equal(customPayload.includeLinkedVideo, true);
});

test('R3 Tier 1: Payload validation', (t) => {
  const mgr = new TrackSelectionManager();
  const validPayload = mgr.createTrackPayload();
  assert.equal(mgr.validateTrackPayload(validPayload), true);

  assert.equal(mgr.validateTrackPayload(null), false);
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: 'yes' }), false);
  assert.equal(mgr.validateTrackPayload({ includeLinkedVideo: true, audioTracks: 'A1' }), false);
});
