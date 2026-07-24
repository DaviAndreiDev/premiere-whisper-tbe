/**
 * Domínio do transcript: store, projeção, silêncios, ranges de edição.
 * CEP-friendly (sem módulos ES).
 */
'use strict';

var TranscriptCore = (function () {
  var PADDING_MS = 30;
  var PARA_GAP_SEC = 0.9;

  function emptyDoc() {
    return {
      version: 1,
      mode: 'sequence_mix',
      sequenceName: '',
      language: 'pt',
      model: '',
      createdAt: '',
      audioPath: '',
      srtPath: '',
      words: [],
      edits: {
        deletedWordIds: [],
        textOverrides: {}
      },
      silenceOpts: {
        minGapSec: 0.75,
        minRmsDb: -40,
        useGap: true,
        useAmplitude: false
      }
    };
  }

  function loadFromWordsJson(raw, meta) {
    var doc = emptyDoc();
    meta = meta || {};
    var data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    var list = (data && data.words) || [];
    doc.words = list.map(function (w, i) {
      var n = String(i + 1);
      while (n.length < 4) n = '0' + n;
      return {
        id: w.id || ('w' + n),
        text: String(w.text || w.word || ''),
        start: Number(w.start) || 0,
        end: Number(w.end) || 0,
        conf: w.conf != null ? Number(w.conf) : null
      };
    });
    if (data.meta) {
      doc.language = data.meta.language || doc.language;
      doc.model = data.meta.model || doc.model;
      doc.audioPath = data.meta.audio_path || doc.audioPath;
    }
    if (meta.mode) doc.mode = meta.mode;
    if (meta.sequenceName) doc.sequenceName = meta.sequenceName;
    if (meta.model) doc.model = meta.model;
    if (meta.language) doc.language = meta.language;
    if (meta.srtPath) doc.srtPath = meta.srtPath;
    if (meta.audioPath) doc.audioPath = meta.audioPath;
    doc.createdAt = new Date().toISOString();
    return doc;
  }

  function cloneDoc(doc) {
    return JSON.parse(JSON.stringify(doc));
  }

  function activeWords(doc) {
    var deleted = {};
    (doc.edits.deletedWordIds || []).forEach(function (id) { deleted[id] = true; });
    var overrides = doc.edits.textOverrides || {};
    return (doc.words || [])
      .filter(function (w) { return !deleted[w.id]; })
      .map(function (w) {
        return {
          id: w.id,
          text: overrides[w.id] != null ? overrides[w.id] : w.text,
          start: w.start,
          end: w.end,
          conf: w.conf,
          originalText: w.text
        };
      })
      .sort(function (a, b) { return a.start - b.start; });
  }

  function buildParagraphs(words, gapSec) {
    gapSec = gapSec == null ? PARA_GAP_SEC : gapSec;
    var paras = [];
    var cur = [];
    var i;
    for (i = 0; i < words.length; i++) {
      var w = words[i];
      if (cur.length) {
        var prev = cur[cur.length - 1];
        var gap = w.start - prev.end;
        var strong = /[.!?…]$/.test(prev.text);
        if (gap >= gapSec || strong) {
          paras.push(cur);
          cur = [];
        }
      }
      cur.push(w);
    }
    if (cur.length) paras.push(cur);
    return paras;
  }

  function wordAtTime(words, t) {
    var i;
    for (i = 0; i < words.length; i++) {
      if (t >= words[i].start && t < words[i].end + 0.05) return words[i];
    }
    // nearest previous
    var best = null;
    for (i = 0; i < words.length; i++) {
      if (words[i].start <= t) best = words[i];
      else break;
    }
    return best;
  }

  /**
   * Range de corte para palavras selecionadas.
   * - padding pequeno (ms)
   * - NÃO invade a palavra vizinha (clamp com gap de 5ms)
   */
  function selectionRange(words, selectedIds, paddingMs) {
    paddingMs = paddingMs == null ? 0 : paddingMs;
    var set = {};
    selectedIds.forEach(function (id) { set[id] = true; });
    var all = (words || []).slice().sort(function (a, b) { return a.start - b.start; });
    var sel = all.filter(function (w) { return set[w.id]; });
    if (!sel.length) return null;
    sel.sort(function (a, b) { return a.start - b.start; });

    var rawStart = sel[0].start;
    var rawEnd = sel[sel.length - 1].end;
    var pad = Math.max(0, paddingMs) / 1000;

    // vizinhos (entre todas as palavras ativas)
    var iFirst = -1;
    var iLast = -1;
    var i;
    for (i = 0; i < all.length; i++) {
      if (all[i].id === sel[0].id) iFirst = i;
      if (all[i].id === sel[sel.length - 1].id) iLast = i;
    }
    var prevEnd = iFirst > 0 ? all[iFirst - 1].end : 0;
    var nextStart = (iLast >= 0 && iLast < all.length - 1) ? all[iLast + 1].start : rawEnd + 10;
    var gap = 0.005; // 5ms de folga pra não comer a vizinha

    var start = Math.max(0, rawStart - pad);
    var end = rawEnd + pad;
    // clamp: não entrar no terreno da palavra anterior/próxima
    if (start < prevEnd + gap) start = Math.min(rawStart, Math.max(prevEnd + gap, 0));
    if (end > nextStart - gap) end = Math.max(rawEnd, nextStart - gap);
    if (end <= start) {
      start = rawStart;
      end = Math.max(rawEnd, rawStart + 0.02);
    }

    return {
      start: start,
      end: end,
      rawStart: rawStart,
      rawEnd: rawEnd,
      wordIds: sel.map(function (w) { return w.id; }),
      kind: 'words'
    };
  }

  /** Palavra deve sumir do transcript? Centro no corte OU ≥50% de overlap. */
  function wordMostlyInRange(w, rangeStart, rangeEnd) {
    var wDur = Math.max(0.001, (w.end || 0) - (w.start || 0));
    var o0 = Math.max(w.start, rangeStart);
    var o1 = Math.min(w.end, rangeEnd);
    var overlap = Math.max(0, o1 - o0);
    var mid = (w.start + w.end) / 2;
    if (mid >= rangeStart && mid < rangeEnd) return true;
    if (overlap / wDur >= 0.5) return true;
    return false;
  }

  /**
   * Após ripple delete no range [start,end], remove words (centro/≥50%) e shift.
   */
  function applyRippleToDoc(doc, rangeStart, rangeEnd) {
    var dur = rangeEnd - rangeStart;
    if (dur <= 0) return doc;
    var deleted = {};
    (doc.edits.deletedWordIds || []).forEach(function (id) { deleted[id] = true; });

    doc.words = (doc.words || []).map(function (w) {
      if (wordMostlyInRange(w, rangeStart, rangeEnd)) {
        deleted[w.id] = true;
        return w;
      }
      // toca a borda do corte mas não é a palavra alvo: só trim leve
      if (w.end > rangeStart && w.start < rangeStart && w.end <= rangeEnd) {
        return {
          id: w.id,
          text: w.text,
          start: w.start,
          end: rangeStart,
          conf: w.conf
        };
      }
      if (w.start >= rangeStart && w.start < rangeEnd && w.end > rangeEnd) {
        // centro provavelmente no range — se não caiu no mostly, empurra início
        return {
          id: w.id,
          text: w.text,
          start: rangeEnd,
          end: w.end,
          conf: w.conf
        };
      }
      if (w.start >= rangeEnd - 0.0001) {
        return {
          id: w.id,
          text: w.text,
          start: Math.max(0, w.start - dur),
          end: Math.max(0, w.end - dur),
          conf: w.conf
        };
      }
      return w;
    });

    doc.edits.deletedWordIds = Object.keys(deleted);
    doc.words = doc.words.filter(function (w) {
      if (deleted[w.id]) return false;
      // descarta lixo de duração zero
      return (w.end - w.start) >= 0.01;
    });
    doc.edits.deletedWordIds = [];
    return doc;
  }

  /**
   * Após um ripple, atualiza lista de silêncios VU (remove o range e shift os posteriores).
   */
  function applyRippleToSilences(silences, rangeStart, rangeEnd) {
    var dur = rangeEnd - rangeStart;
    if (!silences || !silences.length || dur <= 0) return silences || [];
    var out = [];
    var i;
    for (i = 0; i < silences.length; i++) {
      var s = silences[i];
      // remove se sobrepõe o range cortado
      if (s.end > rangeStart && s.start < rangeEnd) continue;
      if (s.start >= rangeEnd - 0.0001) {
        out.push({
          id: s.id,
          start: Math.max(0, s.start - dur),
          end: Math.max(0, s.end - dur),
          duration: s.duration,
          source: s.source || 'vu_rms'
        });
      } else {
        out.push(s);
      }
    }
    // recalcula duration
    return out.map(function (s) {
      return {
        id: s.id,
        start: s.start,
        end: s.end,
        duration: Math.max(0, s.end - s.start),
        source: s.source || 'vu_rms'
      };
    });
  }

  function findSilenceById(silences, id) {
    if (!silences) return null;
    var i;
    for (i = 0; i < silences.length; i++) {
      if (silences[i].id === id) return silences[i];
    }
    return null;
  }

  function setTextOverride(doc, wordId, text) {
    if (!doc.edits.textOverrides) doc.edits.textOverrides = {};
    doc.edits.textOverrides[wordId] = text;
    // também atualiza base se existir
    var i;
    for (i = 0; i < doc.words.length; i++) {
      if (doc.words[i].id === wordId) {
        doc.words[i].text = text;
        break;
      }
    }
    return doc;
  }

  /** Silêncios por gap entre palavras */
  function detectGapSilences(words, minGapSec) {
    minGapSec = minGapSec == null ? 0.75 : minGapSec;
    var out = [];
    var i;
    for (i = 0; i < words.length - 1; i++) {
      var a = words[i];
      var b = words[i + 1];
      var gap = b.start - a.end;
      if (gap >= minGapSec) {
        out.push({
          id: 'sil_gap_' + i,
          start: a.end,
          end: b.start,
          duration: gap,
          source: 'gap'
        });
      }
    }
    return out;
  }

  /**
   * Merge de intervalos [start,end]
   */
  function mergeIntervals(list, minDur) {
    minDur = minDur == null ? 0.2 : minDur;
    if (!list || !list.length) return [];
    var sorted = list.slice().sort(function (a, b) { return a.start - b.start; });
    var merged = [sorted[0]];
    var i;
    for (i = 1; i < sorted.length; i++) {
      var last = merged[merged.length - 1];
      var cur = sorted[i];
      if (cur.start <= last.end + 0.02) {
        last.end = Math.max(last.end, cur.end);
        last.duration = last.end - last.start;
        if (cur.source && last.source !== cur.source) last.source = 'both';
      } else {
        merged.push({
          id: cur.id,
          start: cur.start,
          end: cur.end,
          duration: cur.end - cur.start,
          source: cur.source
        });
      }
    }
    return merged.filter(function (x) { return x.duration >= minDur; });
  }

  /**
   * Após fingerprint mudar por corte externo: remove words fora [0, duration]
   * e que caem em “buracos” se soubermos — MVP: trim por duration da sequence.
   */
  function resyncAfterExternalEdit(doc, sequenceDuration, prevDuration) {
    if (sequenceDuration == null || sequenceDuration <= 0) return { doc: doc, confidence: 'low' };
    var words = activeWords(doc);
    if (!words.length) return { doc: doc, confidence: 'high' };

    // se encurtou, corta words além do fim
    if (prevDuration != null && sequenceDuration < prevDuration - 0.05) {
      var cutAmount = prevDuration - sequenceDuration;
      // heurística fraca: remove do fim
      var keepEnd = sequenceDuration;
      doc.words = doc.words.filter(function (w) { return w.start < keepEnd; });
      doc.words.forEach(function (w) {
        if (w.end > keepEnd) w.end = keepEnd;
      });
      return { doc: doc, confidence: 'medium', note: 'Timeline encolheu ~' + cutAmount.toFixed(2) + 's' };
    }

    if (prevDuration != null && Math.abs(sequenceDuration - prevDuration) < 0.05) {
      return { doc: doc, confidence: 'high' };
    }

    return { doc: doc, confidence: 'low', note: 'Montagem mudou — considere re-transcrever' };
  }

  function sanitizeFileName(name) {
    return String(name || 'sequence')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 80);
  }

  function formatSrtTimestamp(seconds) {
    seconds = Math.max(0, Number(seconds) || 0);
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = Math.floor(seconds % 60);
    var ms = Math.floor((seconds - Math.floor(seconds)) * 1000);
    function z2(n) { return (n < 10 ? '0' : '') + n; }
    function z3(n) { return (n < 10 ? '00' : n < 100 ? '0' : '') + n; }
    return z2(h) + ':' + z2(m) + ':' + z2(s) + ',' + z3(ms);
  }

  function wordsToSrt(words, opts) {
    opts = opts || {};
    var maxChars = Number(opts.maxChars) || 42;
    var maxWords = Number(opts.maxWords) || 8;
    var maxDuration = Number(opts.maxDuration) || 4.0;

    var cues = [];
    var currentCue = [];
    var i;

    function flushCue() {
      if (!currentCue.length) return;
      var text = currentCue.map(function (w) { return w.text; }).join(' ');
      var start = currentCue[0].start;
      var end = currentCue[currentCue.length - 1].end;
      cues.push({ start: start, end: end, text: text });
      currentCue = [];
    }

    for (i = 0; i < words.length; i++) {
      var w = words[i];
      if (currentCue.length) {
        var currentText = currentCue.map(function (x) { return x.text; }).join(' ') + ' ' + w.text;
        var currentDur = w.end - currentCue[0].start;
        if (currentText.length > maxChars || currentCue.length >= maxWords || currentDur > maxDuration) {
          flushCue();
        }
      }
      currentCue.push(w);
      if (/[.!?…]$/.test(w.text)) {
        flushCue();
      }
    }
    flushCue();

    var lines = [];
    for (i = 0; i < cues.length; i++) {
      var c = cues[i];
      lines.push(String(i + 1));
      lines.push(formatSrtTimestamp(c.start) + ' --> ' + formatSrtTimestamp(c.end));
      lines.push(c.text);
      lines.push('');
    }
    return lines.join('\r\n');
  }

  return {
    PADDING_MS: PADDING_MS,
    PARA_GAP_SEC: PARA_GAP_SEC,
    emptyDoc: emptyDoc,
    loadFromWordsJson: loadFromWordsJson,
    cloneDoc: cloneDoc,
    activeWords: activeWords,
    buildParagraphs: buildParagraphs,
    wordAtTime: wordAtTime,
    selectionRange: selectionRange,
    applyRippleToDoc: applyRippleToDoc,
    applyRippleToSilences: applyRippleToSilences,
    findSilenceById: findSilenceById,
    setTextOverride: setTextOverride,
    detectGapSilences: detectGapSilences,
    mergeIntervals: mergeIntervals,
    resyncAfterExternalEdit: resyncAfterExternalEdit,
    sanitizeFileName: sanitizeFileName,
    wordsToSrt: wordsToSrt
  };
})();
