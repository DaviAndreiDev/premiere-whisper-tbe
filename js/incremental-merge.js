/**
 * Incremental Gap Detection & Transcript Merge Module (R5)
 * Compatible with Node.js and CEP browser environment.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.IncrementalMerge = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function detectTimelineGaps(sequenceDuration, existingWords, options) {
    options = options || {};
    var minGapSec = typeof options.minGapSec === 'number' ? options.minGapSec : 0.5;
    var dur = typeof sequenceDuration === 'number' ? sequenceDuration : 0;
    if (dur <= 0) return [];

    var activeWords = (existingWords || []).slice().sort(function (a, b) { return a.start - b.start; });
    var gaps = [];

    if (!activeWords.length) {
      if (dur >= minGapSec) {
        gaps.push({ start: 0, end: dur, duration: dur });
      }
      return gaps;
    }

    // Gap at start of timeline
    if (activeWords[0].start >= minGapSec) {
      gaps.push({ start: 0, end: activeWords[0].start, duration: activeWords[0].start });
    }

    // Gaps between words
    var i;
    for (i = 0; i < activeWords.length - 1; i++) {
      var currentWord = activeWords[i];
      var nextWord = activeWords[i + 1];
      var gapLen = nextWord.start - currentWord.end;
      if (gapLen >= minGapSec) {
        gaps.push({
          start: currentWord.end,
          end: nextWord.start,
          duration: gapLen
        });
      }
    }

    // Gap at end of timeline
    var lastWord = activeWords[activeWords.length - 1];
    if (dur - lastWord.end >= minGapSec) {
      gaps.push({
        start: lastWord.end,
        end: dur,
        duration: dur - lastWord.end
      });
    }

    return gaps;
  }

  function compareSnapshot(currentClips, baselineClips) {
    baselineClips = baselineClips || [];
    currentClips = currentClips || [];

    var baselineMap = {};
    var i;
    for (i = 0; i < baselineClips.length; i++) {
      var b = baselineClips[i];
      baselineMap[b.id || (b.name + '_' + b.start)] = b;
    }

    var untranscribedClips = [];
    for (i = 0; i < currentClips.length; i++) {
      var c = currentClips[i];
      var key = c.id || (c.name + '_' + c.start);
      if (!baselineMap[key]) {
        untranscribedClips.push(c);
      }
    }

    return untranscribedClips;
  }

  function mergeNewSegments(existingWords, newWords) {
    existingWords = existingWords || [];
    newWords = newWords || [];

    var existingIds = {};
    var i;
    for (i = 0; i < existingWords.length; i++) {
      existingIds[existingWords[i].id] = true;
    }

    var merged = existingWords.slice();

    for (i = 0; i < newWords.length; i++) {
      var nw = newWords[i];
      if (existingIds[nw.id]) continue; // Avoid duplicate IDs

      // Avoid exact overlapping duplicates
      var isDup = false;
      var j;
      for (j = 0; j < existingWords.length; j++) {
        var ew = existingWords[j];
        if (Math.abs(ew.start - nw.start) < 0.05 && Math.abs(ew.end - nw.end) < 0.05 && ew.text === nw.text) {
          isDup = true;
          break;
        }
      }
      if (!isDup) {
        merged.push(nw);
      }
    }

    // Maintain strict ascending timestamp order
    merged.sort(function (a, b) { return a.start - b.start; });

    return merged;
  }

  function findUntranscribedGaps(snapshotClips, existingWords, options) {
    var dur = 0;
    if (typeof snapshotClips === 'number') {
      dur = snapshotClips;
    } else if (snapshotClips && typeof snapshotClips.duration === 'number') {
      dur = snapshotClips.duration;
    } else if (Array.isArray(snapshotClips)) {
      snapshotClips.forEach(function (c) {
        if (c && typeof c.end === 'number' && c.end > dur) dur = c.end;
      });
    }
    return detectTimelineGaps(dur, existingWords, options);
  }

  function mergeIncrementalWords(existingWords, newWords) {
    return mergeNewSegments(existingWords, newWords);
  }

  function IncrementalMergeManager() {
  }
  IncrementalMergeManager.prototype.detectTimelineGaps = detectTimelineGaps;
  IncrementalMergeManager.prototype.findUntranscribedGaps = findUntranscribedGaps;
  IncrementalMergeManager.prototype.compareSnapshot = compareSnapshot;
  IncrementalMergeManager.prototype.mergeNewSegments = mergeNewSegments;
  IncrementalMergeManager.prototype.mergeIncrementalWords = mergeIncrementalWords;

  return {
    detectTimelineGaps: detectTimelineGaps,
    findUntranscribedGaps: findUntranscribedGaps,
    compareSnapshot: compareSnapshot,
    mergeNewSegments: mergeNewSegments,
    mergeIncrementalWords: mergeIncrementalWords,
    IncrementalMergeManager: IncrementalMergeManager
  };
}));
