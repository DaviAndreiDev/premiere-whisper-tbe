/**
 * Filler Detection & Batch Ripple Delete Ordering Module (R1)
 * Compatible with Node.js and CEP browser environment.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.FillerDetector = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_FILLERS = [
    'éé', 'é', 'tipo', 'né', 'hum', 'ah', 'ahn', 'er', 'ãh',
    'tipo assim', 'então', 'ou seja', 'sabe', 'tá', 'bom', 'viu'
  ];

  function normalizeText(text) {
    if (!text) return '';
    return String(text)
      .toLowerCase()
      .trim()
      .replace(/^[.,!?;:…"'“”()«»\[\]{}!?-]+|[.,!?;:…"'“”()«»\[\]{}!?-]+$/g, '');
  }

  function isFillerWord(text, customFillers) {
    var normalized = normalizeText(text);
    if (!normalized) return false;
    var list = (customFillers && customFillers.length) ? customFillers : DEFAULT_FILLERS;
    var i;
    for (i = 0; i < list.length; i++) {
      if (normalizeText(list[i]) === normalized) {
        return true;
      }
    }
    return false;
  }

  function detectFillers(words, options) {
    options = options || {};
    var fillersList = options.customFillers || DEFAULT_FILLERS;
    var results = [];
    if (!words || !words.length) return results;

    var i;
    for (i = 0; i < words.length; i++) {
      var w = words[i];
      if (isFillerWord(w.text, fillersList)) {
        results.push({
          word: w,
          index: i,
          fillerToken: normalizeText(w.text)
        });
      }
    }
    return results;
  }

  function getBatchRippleDeleteRanges(fillerItems, paddingMs) {
    paddingMs = paddingMs || 0;
    var padSec = Math.max(0, paddingMs) / 1000;
    if (!fillerItems || !fillerItems.length) return [];

    var rawRanges = [];
    var i;
    for (i = 0; i < fillerItems.length; i++) {
      var item = fillerItems[i];
      var w = item.word || item;
      if (w && typeof w.start === 'number' && typeof w.end === 'number') {
        var start = Math.max(0, w.start - padSec);
        var end = w.end + padSec;
        rawRanges.push({
          start: start,
          end: end,
          wordIds: [w.id || ('w_' + i)],
          originalStart: w.start,
          originalEnd: w.end
        });
      }
    }

    if (!rawRanges.length) return [];

    // Sort ascending first to merge overlapping/contiguous ranges
    rawRanges.sort(function (a, b) { return a.start - b.start; });

    var merged = [rawRanges[0]];
    for (i = 1; i < rawRanges.length; i++) {
      var last = merged[merged.length - 1];
      var curr = rawRanges[i];
      if (curr.start <= last.end + 0.005) {
        last.end = Math.max(last.end, curr.end);
        last.wordIds = last.wordIds.concat(curr.wordIds);
      } else {
        merged.push(curr);
      }
    }

    // Crucial R1 requirement: Sort in REVERSE CHRONOLOGICAL ORDER (highest start timestamp first)
    // to preserve clip indices during batch ripple deletes on the timeline
    merged.sort(function (a, b) { return b.start - a.start; });

    return merged;
  }

  function preserveAlignmentAfterRipple(words, rangeStart, rangeEnd) {
    if (!words || !words.length) return [];
    var dur = rangeEnd - rangeStart;
    if (dur <= 0) return words.slice();

    var result = [];
    var i;
    for (i = 0; i < words.length; i++) {
      var w = words[i];
      // Check overlap
      var mid = (w.start + w.end) / 2;
      if (mid >= rangeStart && mid < rangeEnd) {
        // Deleted word
        continue;
      }
      if (w.start >= rangeEnd) {
        // Shift downstream words left
        result.push({
          id: w.id,
          text: w.text,
          start: Math.max(0, w.start - dur),
          end: Math.max(0, w.end - dur),
          conf: w.conf
        });
      } else if (w.end <= rangeStart) {
        // Upstream words unchanged
        result.push({
          id: w.id,
          text: w.text,
          start: w.start,
          end: w.end,
          conf: w.conf
        });
      } else {
        // Boundary overlap: trim word duration
        var newStart = w.start >= rangeStart ? Math.max(0, w.start - dur) : w.start;
        var newEnd = w.end > rangeStart && w.end <= rangeEnd ? rangeStart : Math.max(0, w.end - dur);
        if (newEnd - newStart >= 0.01) {
          result.push({
            id: w.id,
            text: w.text,
            start: newStart,
            end: newEnd,
            conf: w.conf
          });
        }
      }
    }
    return result;
  }

  return {
    DEFAULT_FILLERS: DEFAULT_FILLERS,
    normalizeText: normalizeText,
    isFillerWord: isFillerWord,
    detectFillers: detectFillers,
    getBatchRippleDeleteRanges: getBatchRippleDeleteRanges,
    preserveAlignmentAfterRipple: preserveAlignmentAfterRipple
  };
}));
