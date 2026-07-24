/**
 * Render do painel de transcrição estilo Premiere.
 */
'use strict';

var TranscriptUI = (function () {
  var root = null;
  var onWordClick = null;
  var onSelectionChange = null;
  var onWordEdit = null;
  var selected = {};
  var anchorId = null;
  var activeWordId = null;

  function init(el, handlers) {
    root = el;
    handlers = handlers || {};
    onWordClick = handlers.onWordClick || function () {};
    onSelectionChange = handlers.onSelectionChange || function () {};
    onWordEdit = handlers.onWordEdit || function () {};
  }

  function clearSelection() {
    selected = {};
    anchorId = null;
    paintSelection();
    onSelectionChange([]);
  }

  function getSelectedIds() {
    return Object.keys(selected).filter(function (k) { return selected[k]; });
  }

  function paintSelection() {
    if (!root) return;
    var nodes = root.querySelectorAll('.tw, .tx-silence');
    var i;
    for (i = 0; i < nodes.length; i++) {
      var id = nodes[i].getAttribute('data-id') || nodes[i].getAttribute('data-sil-id');
      if (selected[id]) nodes[i].classList.add('sel');
      else nodes[i].classList.remove('sel');
      if (nodes[i].classList.contains('tw')) {
        if (id === activeWordId) nodes[i].classList.add('playhead');
        else nodes[i].classList.remove('playhead');
      }
    }
  }

  function setActiveWord(id) {
    activeWordId = id;
    paintSelection();
    if (id && root) {
      var el = root.querySelector('.tw[data-id="' + id + '"]');
      if (el && el.scrollIntoView) {
        try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
        catch (e) { el.scrollIntoView(false); }
      }
    }
  }

  /**
   * Intercala palavras e silêncios por tempo (cada silêncio aparece 1x).
   * paragraphs: array de arrays de words
   * silences: [{id,start,end,duration}]
   */
  function render(paragraphs, silences, fillerIds, options) {
    if (!root) return;
    options = options || {};
    var highlightLowConf = !!options.highlightLowConf;
    var confThreshold = typeof options.confThreshold === 'number' ? options.confThreshold : 0.7;
    var filter = options.confidenceFilter;

    silences = (silences || []).slice().sort(function (a, b) { return a.start - b.start; });
    var fillerSet = null;
    if (fillerIds) {
      if (Array.isArray(fillerIds)) fillerSet = new Set(fillerIds);
      else if (fillerIds instanceof Set) fillerSet = fillerIds;
    }

    if (!paragraphs || !paragraphs.length) {
      root.innerHTML =
        '<div class="tx-empty">' +
        '  <div class="tx-empty-icon">' +
        '    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#6c5ce7" stroke-width="1.5"><path d="M12 3v18M3 12h18M7 8l10 8M7 16L17 8" stroke-linecap="round"/></svg>' +
        '  </div>' +
        '  <h2 class="tx-empty-title">Transcrever clipe / sequência</h2>' +
        '  <p class="tx-empty-sub">Gere a transcrição do áudio com o OpenAI Whisper para editar o vídeo diretamente pelo texto.</p>' +
        '  <div class="tx-empty-actions">' +
        '    <button class="pp-btn-primary-blue" id="btn-empty-transcrever">' +
        '      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style="margin-right:6px;vertical-align:-2px;"><path d="M8 5v14l11-7z"/></svg>' +
        '      Transcrever sequência' +
        '    </button>' +
        '  </div>' +
        '  <div class="tx-empty-deps-box">' +
        '    <span class="tx-empty-deps-label">Ambiente & Dependências:</span>' +
        '    <div class="tx-empty-deps-btns">' +
        '      <button class="pp-btn-subtle" id="btn-empty-verificar">🔍 Verificar dependências</button>' +
        '      <button class="pp-btn-subtle-blue" id="btn-empty-instalar">⚡ Instalar dependências (Python/IA)</button>' +
        '    </div>' +
        '    <div id="tx-empty-status" class="tx-empty-status" style="display:none;"></div>' +
        '  </div>' +
        '</div>';
      return;
    }

    // Flatten words with paragraph breaks
    var flat = [];
    var pi, wi;
    for (pi = 0; pi < paragraphs.length; pi++) {
      for (wi = 0; wi < paragraphs[pi].length; wi++) {
        flat.push({ type: 'word', para: pi, w: paragraphs[pi][wi] });
      }
      if (pi < paragraphs.length - 1) {
        flat.push({ type: 'break', para: pi });
      }
    }

    // Build timeline events: words + silences (silences only if duration ok — already filtered)
    var events = [];
    flat.forEach(function (item) {
      if (item.type === 'word') {
        events.push({ t: item.w.start, kind: 'word', item: item });
      } else {
        events.push({ t: item.item ? 0 : 0, kind: 'break', item: item, order: 1 });
      }
    });
    // Simpler approach: walk words in order, insert silence if it falls between word_i.end and word_{i+1}.start
    var allWords = [];
    for (pi = 0; pi < paragraphs.length; pi++) {
      for (wi = 0; wi < paragraphs[pi].length; wi++) {
        allWords.push({ w: paragraphs[pi][wi], para: pi, isFirst: wi === 0 && pi > 0 });
      }
    }

    var usedSil = {};
    var html = [];
    html.push('<div class="tx-para">');
    var curPara = 0;

    function openPara(p) {
      if (p !== curPara) {
        html.push('</div><div class="tx-para">');
        curPara = p;
      }
    }

    // silences before first word
    injectSilences(html, silences, usedSil, -1e9, allWords.length ? allWords[0].w.start : 1e9);

    for (var i = 0; i < allWords.length; i++) {
      var entry = allWords[i];
      var w = entry.w;
      if (entry.isFirst) openPara(entry.para);
      else if (i === 0) curPara = entry.para;

      var isFiller = fillerSet && fillerSet.has(w.id);
      var isLowConf = false;
      if (highlightLowConf) {
        if (filter && typeof filter.isLowConfidence === 'function') {
          isLowConf = filter.isLowConfidence(w.conf, confThreshold);
        } else {
          var cVal = w.conf != null ? Number(w.conf) : null;
          isLowConf = (cVal === null || isNaN(cVal)) ? true : (cVal < confThreshold);
        }
      }

      var cls = 'tw' +
        (isFiller ? ' tw-filler filler-word' : '') +
        (isLowConf ? ' low-conf low-confidence-highlight' : '');

      var titleParts = [formatTime(w.start)];
      if (w.conf != null && !isNaN(w.conf)) {
        var pct = Math.round(Number(w.conf) * 100);
        titleParts.push('Confiança: ' + pct + '%');
      } else if (isLowConf && highlightLowConf) {
        titleParts.push('Confiança: N/A');
      }
      if (isFiller) {
        titleParts.push('(Vício de linguagem)');
      }

      var titleAttr = titleParts.join(' · ');

      html.push(
        '<span class="' + cls + '" data-id="' + escapeAttr(w.id) + '" data-start="' + w.start +
        '" data-end="' + w.end + '" title="' + escapeAttr(titleAttr) + '">' +
        escapeHtml(w.text) + '</span> '
      );

      var nextStart = (i + 1 < allWords.length) ? allWords[i + 1].w.start : 1e12;
      // silences starting after this word ends and before next word
      injectSilences(html, silences, usedSil, w.end - 0.02, nextStart + 0.02);

      // paragraph break visual when next word is new para
      if (i + 1 < allWords.length && allWords[i + 1].para !== entry.para) {
        html.push('</div><div class="tx-para">');
        curPara = allWords[i + 1].para;
      }
    }

    // trailing silences
    injectSilences(html, silences, usedSil, allWords.length ? allWords[allWords.length - 1].w.end : 0, 1e12);

    // any leftover silences (edge cases)
    silences.forEach(function (s) {
      if (!usedSil[s.id]) {
        html.push(silenceHtml(s));
        usedSil[s.id] = true;
      }
    });

    html.push('</div>');
    root.innerHTML = html.join('');
    bindWordEvents();
    paintSelection();
  }

  function injectSilences(html, silences, usedSil, fromT, toT) {
    var i;
    for (i = 0; i < silences.length; i++) {
      var s = silences[i];
      if (usedSil[s.id]) continue;
      // silence center or start inside window
      var mid = (s.start + s.end) / 2;
      if (mid >= fromT && mid < toT) {
        html.push(silenceHtml(s));
        usedSil[s.id] = true;
      }
    }
  }

  function silenceHtml(s) {
    return (
      '<span class="tx-silence" data-sil-id="' + escapeAttr(s.id) +
      '" data-id="' + escapeAttr(s.id) +
      '" data-start="' + s.start + '" data-end="' + s.end +
      '" title="Silêncio VU ' + formatTime(s.start) + '–' + formatTime(s.end) +
      ' (' + s.duration.toFixed(2) + 's)">' +
      '⏸ ' + s.duration.toFixed(1) + 's</span> '
    );
  }

  function bindWordEvents() {
    if (!root) return;
    root.onclick = function (ev) {
      var t = ev.target;
      if (t.classList.contains('tx-silence')) {
        var sid = t.getAttribute('data-sil-id');
        var ss = parseFloat(t.getAttribute('data-start'));
        var se = parseFloat(t.getAttribute('data-end'));
        if (ev.shiftKey && anchorId) {
          // ignore shift on silence for now
        } else {
          selected = {};
          selected[sid] = true;
          anchorId = sid;
          paintSelection();
          onSelectionChange(getSelectedIds());
        }
        onWordClick({ id: sid, start: ss, end: se, isSilence: true });
        return;
      }
      if (!t.classList.contains('tw')) return;
      var id = t.getAttribute('data-id');
      var start = parseFloat(t.getAttribute('data-start'));
      var end = parseFloat(t.getAttribute('data-end'));

      if (ev.shiftKey && anchorId) {
        selectBetween(anchorId, id);
      } else {
        selected = {};
        selected[id] = true;
        anchorId = id;
        paintSelection();
        onSelectionChange(getSelectedIds());
      }
      onWordClick({ id: id, start: start, end: end, text: t.textContent, isSilence: false });
    };

    root.ondblclick = function (ev) {
      var t = ev.target;
      if (!t.classList.contains('tw')) return;
      var id = t.getAttribute('data-id');
      var current = t.textContent;
      var next = window.prompt('Editar palavra (só visualização / legendas):', current);
      if (next != null && next !== current) {
        t.textContent = next;
        onWordEdit(id, next);
      }
    };
  }

  function selectBetween(idA, idB) {
    if (!root) return;
    var nodes = root.querySelectorAll('.tw');
    var ids = [];
    var i;
    for (i = 0; i < nodes.length; i++) ids.push(nodes[i].getAttribute('data-id'));
    var ia = ids.indexOf(idA);
    var ib = ids.indexOf(idB);
    if (ia < 0 || ib < 0) return;
    var lo = Math.min(ia, ib);
    var hi = Math.max(ia, ib);
    selected = {};
    for (i = lo; i <= hi; i++) selected[ids[i]] = true;
    paintSelection();
    onSelectionChange(getSelectedIds());
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeAttr(s) {
    return String(s).replace(/"/g, '&quot;');
  }

  function formatTime(sec) {
    sec = Math.max(0, Number(sec) || 0);
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    var f = Math.floor((sec - Math.floor(sec)) * 100);
    function z(n) { return (n < 10 ? '0' : '') + n; }
    return z(m) + ':' + z(s) + '.' + z(f);
  }

  function renderSilenceList(el, silences) {
    if (!el) return;
    if (!silences || !silences.length) {
      el.innerHTML = '<p class="muted">Nenhum silêncio VU com o threshold atual. Ajuste dB / duração e clique em Analisar VU.</p>';
      return;
    }
    var html = ['<ul class="sil-list">'];
    silences.forEach(function (s, idx) {
      html.push(
        '<li data-idx="' + idx + '">' +
        '<label><input type="checkbox" class="sil-cb" data-start="' + s.start +
        '" data-end="' + s.end + '" checked> ' +
        formatTime(s.start) + ' → ' + formatTime(s.end) +
        ' <span class="muted">(' + s.duration.toFixed(2) + 's · ' + (s.source || 'vu') + ')</span></label></li>'
      );
    });
    html.push('</ul>');
    el.innerHTML = html.join('');
  }

  function getCheckedSilences(el) {
    if (!el) return [];
    var cbs = el.querySelectorAll('.sil-cb:checked');
    var out = [];
    var i;
    for (i = 0; i < cbs.length; i++) {
      out.push({
        start: parseFloat(cbs[i].getAttribute('data-start')),
        end: parseFloat(cbs[i].getAttribute('data-end'))
      });
    }
    return out;
  }

  function setSelectedIds(ids) {
    selected = {};
    if (Array.isArray(ids)) {
      var i;
      for (i = 0; i < ids.length; i++) {
        if (ids[i]) selected[ids[i]] = true;
      }
    }
    paintSelection();
    if (onSelectionChange) onSelectionChange(getSelectedIds());
  }

  return {
    init: init,
    render: render,
    setActiveWord: setActiveWord,
    clearSelection: clearSelection,
    getSelectedIds: getSelectedIds,
    setSelectedIds: setSelectedIds,
    renderSilenceList: renderSilenceList,
    getCheckedSilences: getCheckedSilences,
    formatTime: formatTime
  };
})();
