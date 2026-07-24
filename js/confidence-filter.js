/**
 * Low Confidence Score Highlighting & Filtering Module (R4)
 * Compatible with Node.js and CEP browser environment.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.ConfidenceFilter = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_THRESHOLD = 0.7;

  function ConfidenceFilter(initialThreshold) {
    this.threshold = (typeof initialThreshold === 'number' && initialThreshold >= 0 && initialThreshold <= 1)
      ? initialThreshold
      : DEFAULT_THRESHOLD;
  }

  ConfidenceFilter.prototype.setCustomThreshold = function (newThreshold) {
    if (typeof newThreshold === 'number' && !isNaN(newThreshold)) {
      this.threshold = Math.max(0, Math.min(1, newThreshold));
    }
    return this.threshold;
  };

  ConfidenceFilter.prototype.isLowConfidence = function (conf, customThreshold) {
    var thresh = typeof customThreshold === 'number' ? customThreshold : this.threshold;
    if (conf === null || conf === undefined || typeof conf !== 'number' || isNaN(conf)) {
      return true; // Missing or unrated confidence treated as low confidence for human review
    }
    return conf < thresh;
  };

  ConfidenceFilter.prototype.classifyWord = function (word, customThreshold) {
    if (!word) return null;
    var conf = word.conf != null ? Number(word.conf) : null;
    var lowConf = this.isLowConfidence(conf, customThreshold);

    return {
      id: word.id,
      text: word.text,
      start: word.start,
      end: word.end,
      conf: conf,
      isLowConfidence: lowConf,
      visualClass: lowConf ? 'low-confidence-highlight' : 'normal-confidence'
    };
  };

  ConfidenceFilter.prototype.filterLowConfidenceWords = function (words, customThreshold) {
    if (!words || !words.length) return [];
    var self = this;
    return words.filter(function (w) {
      return self.isLowConfidence(w.conf, customThreshold);
    });
  };

  ConfidenceFilter.prototype.processWordList = function (words, customThreshold) {
    if (!words || !words.length) return [];
    var self = this;
    return words.map(function (w) {
      return self.classifyWord(w, customThreshold);
    });
  };

  return {
    DEFAULT_THRESHOLD: DEFAULT_THRESHOLD,
    ConfidenceFilter: ConfidenceFilter
  };
}));
