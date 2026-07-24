/**
 * Linked Track Selection & ExtendScript Payload Module (R3)
 * Compatible with Node.js and CEP browser environment.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    var exports = factory();
    root.TrackSelectionManager = exports.TrackSelectionManager;
    root.MODES = exports.MODES;
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MODES = {
    AUDIO_ONLY: 'AUDIO_ONLY',
    LINKED_AUDIO_VIDEO: 'LINKED_AUDIO_VIDEO'
  };

  function TrackSelectionManager(initialMode) {
    this.mode = (initialMode === MODES.LINKED_AUDIO_VIDEO) ? MODES.LINKED_AUDIO_VIDEO : MODES.AUDIO_ONLY;
  }

  TrackSelectionManager.prototype.setMode = function (newMode) {
    if (newMode === MODES.LINKED_AUDIO_VIDEO || newMode === MODES.AUDIO_ONLY) {
      this.mode = newMode;
    }
  };

  TrackSelectionManager.prototype.toggleLinkedTracks = function () {
    this.mode = (this.mode === MODES.AUDIO_ONLY) ? MODES.LINKED_AUDIO_VIDEO : MODES.AUDIO_ONLY;
    return this.mode;
  };

  TrackSelectionManager.prototype.createTrackPayload = function (options) {
    options = options || {};
    var mode = options.mode || this.mode;
    var includeLinked = (mode === MODES.LINKED_AUDIO_VIDEO) || !!options.includeLinkedVideo;

    var audioTracks = Array.isArray(options.audioTracks) && options.audioTracks.length ? options.audioTracks : [1];
    var videoTracks = includeLinked ? (Array.isArray(options.videoTracks) && options.videoTracks.length ? options.videoTracks : [1]) : [];

    return {
      mode: mode,
      audioTracks: audioTracks,
      videoTracks: videoTracks,
      includeLinkedVideo: includeLinked,
      targetTrackNames: includeLinked ? ['A1', 'V1'] : ['A1']
    };
  };

  TrackSelectionManager.prototype.formatExtendScriptParams = function (start, end, paddingMs, snapMode, payload) {
    payload = payload || this.createTrackPayload();
    var s = (typeof start === 'number') ? start.toFixed(3) : String(start || '0');
    var e = (typeof end === 'number') ? end.toFixed(3) : String(end || '0');
    var p = (typeof paddingMs === 'number') ? String(paddingMs) : String(paddingMs || '0');
    var snap = String(snapMode || 'in');
    var payloadJson = JSON.stringify(payload);

    return {
      functionName: 'rippleDeleteRangeExt',
      args: [s, e, p, snap, payloadJson],
      serializedCall: 'rippleDeleteRangeExt("' + s + '", "' + e + '", "' + p + '", "' + snap + '", ' + JSON.stringify(payloadJson) + ')'
    };
  };

  TrackSelectionManager.prototype.validateTrackPayload = function (payload) {
    if (!payload || typeof payload !== 'object') return false;
    if (typeof payload.includeLinkedVideo !== 'boolean') return false;
    if (!Array.isArray(payload.audioTracks)) return false;
    return true;
  };

  TrackSelectionManager.MODES = MODES;

  return {
    MODES: MODES,
    TrackSelectionManager: TrackSelectionManager
  };
}));
