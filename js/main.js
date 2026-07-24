'use strict';
console.log('[Whisper] main.js TBE carregado');

var csInterface;
try { csInterface = new CSInterface(); } catch (e) { csInterface = null; }

var PYTHON_EXE = 'C:\\Users\\PC TRABALHO\\AppData\\Local\\Python\\pythoncore-3.14-64\\python.exe';
var SCRIPT_PY = '';
var SILENCE_PY = '';

var State = {
  sequenceName: '',
  projectName: '',
  projectPath: '',
  isTranscribing: false,
  jsxReady: false,
  logLines: [],
  doc: null,
  lastFingerprint: '',
  lastDuration: 0,
  pollBusy: false,
  internalEdit: false,
  selectedIds: [],
  silences: [],
  transcriptPath: '',
  detectedFillers: [],
  fillerWordIds: [],
  trackSelectionManager: null,
  undoRedoManager: null,
  incrementalMergeManager: null,
  confidenceFilter: null,
  highlightLowConfidence: false,
  confidenceThreshold: 0.7,
  get words() {
    return this.doc ? TranscriptCore.activeWords(this.doc) : [];
  }
};

// ============================================================
// Node / CEP helpers
// ============================================================

function getNodeRequire() {
  try {
    if (typeof cep_node !== 'undefined' && cep_node.require) return cep_node.require.bind(cep_node);
  } catch (e0) {}
  try {
    if (window.cep_node && window.cep_node.require) return window.cep_node.require.bind(window.cep_node);
  } catch (e1) {}
  try {
    if (typeof require === 'function') return require;
  } catch (e2) {}
  return null;
}

function handlePythonLine(line) {
  line = String(line || '').replace(/\s+$/, '');
  if (!line) return;
  var m = line.match(/^PROGRESS=(\d+)\|(.*)$/);
  if (m) {
    var pct = parseInt(m[1], 10);
    var msg = m[2] || '';
    var bar = 20 + Math.round((pct / 100) * 60);
    setProgress(bar, msg || (pct + '%'));
    if (pct >= 20 && pct < 100) setStep('step-transcribe', 'active');
    if (pct >= 90) {
      setStep('step-transcribe', 'done');
      setStep('step-srt', 'active');
    }
    if (pct >= 100) setStep('step-srt', 'done');
    return;
  }
  if (line.indexOf('[INFO]') === 0 || line.indexOf('[OK]') === 0 ||
      line.indexOf('[ERRO]') === 0 || line.indexOf('SRT_PATH=') === 0 ||
      line.indexOf('WORDS_JSON=') === 0 || line.indexOf('CUES=') === 0 ||
      line.indexOf('WORDS=') === 0 || line.indexOf('PY') === 0) {
    log(line.indexOf('PY') === 0 ? line : ('PY: ' + line));
  } else if (line.length < 200) {
    log('PY: ' + line);
  }
}

function getCaptionOpts() {
  function num(id, def) {
    var el = document.getElementById(id);
    if (!el) return def;
    var v = parseFloat(el.value);
    return isNaN(v) ? def : v;
  }
  return {
    max_chars: Math.round(num('max-chars', 42)),
    max_words: Math.round(num('max-words', 8)),
    max_duration: num('max-duration', 4),
    min_duration: num('min-duration', 0.8),
    split_gap: num('split-gap', 0.6)
  };
}

function getPaddingMs() {
  var el = document.getElementById('cut-padding-ms');
  var v = el ? parseFloat(el.value) : 30;
  return isNaN(v) ? 30 : v;
}

/** Padding só para silêncios (VU). Palavras usam 0 + clamp de vizinha. */
function getSilencePaddingMs() {
  return getPaddingMs();
}

function getWordPaddingMs() {
  // palavras curtas: padding agressivo come a vizinha (ex.: 30ms*2 + snap 60fps)
  var el = document.getElementById('word-padding-ms');
  if (el) {
    var v = parseFloat(el.value);
    if (!isNaN(v)) return Math.max(0, v);
  }
  return 0;
}

function saveCaptionOpts() {
  try {
    localStorage.setItem('whisper_caption_opts', JSON.stringify(getCaptionOpts()));
    localStorage.setItem('whisper_cut_padding', String(getPaddingMs()));
    localStorage.setItem('whisper_audio_mode', document.getElementById('audio-mode').value);
    localStorage.setItem('whisper_import_srt', document.getElementById('import-srt').checked ? '1' : '0');
    if (State.trackSelectionManager) {
      localStorage.setItem('whisper_linked_selection', State.trackSelectionManager.mode);
    }
  } catch (e) {}
}

function loadCaptionOpts() {
  try {
    var raw = localStorage.getItem('whisper_caption_opts');
    if (raw) {
      var o = JSON.parse(raw);
      if (o.max_chars != null) document.getElementById('max-chars').value = o.max_chars;
      if (o.max_words != null) document.getElementById('max-words').value = o.max_words;
      if (o.max_duration != null) document.getElementById('max-duration').value = o.max_duration;
      if (o.min_duration != null) document.getElementById('min-duration').value = o.min_duration;
      if (o.split_gap != null) document.getElementById('split-gap').value = o.split_gap;
    }
    var pad = localStorage.getItem('whisper_cut_padding');
    if (pad) document.getElementById('cut-padding-ms').value = pad;
    var mode = localStorage.getItem('whisper_audio_mode');
    if (mode) document.getElementById('audio-mode').value = mode;
    var imp = localStorage.getItem('whisper_import_srt');
    if (imp != null) document.getElementById('import-srt').checked = imp === '1';

    var savedMode = localStorage.getItem('whisper_linked_selection');
    if (savedMode && State.trackSelectionManager) {
      State.trackSelectionManager.setMode(savedMode);
      var toggleEl = document.getElementById('toggle-linked-selection');
      if (toggleEl) {
        var ModesObj = (typeof MODES !== 'undefined') ? MODES : (window.MODES || (State.trackSelectionManager.constructor.MODES));
        var linkedVal = (ModesObj && ModesObj.LINKED_AUDIO_VIDEO) ? ModesObj.LINKED_AUDIO_VIDEO : 'LINKED_AUDIO_VIDEO';
        toggleEl.checked = (savedMode === linkedVal);
      }
    }
  } catch (e) {}
}

function applyPreset(name) {
  var presets = {
    curta: { max_chars: 32, max_words: 5, max_duration: 2.5, min_duration: 0.6, split_gap: 0.45 },
    media: { max_chars: 42, max_words: 8, max_duration: 4, min_duration: 0.8, split_gap: 0.6 },
    longa: { max_chars: 64, max_words: 14, max_duration: 6, min_duration: 1.0, split_gap: 0.8 }
  };
  var p = presets[name] || presets.media;
  document.getElementById('max-chars').value = p.max_chars;
  document.getElementById('max-words').value = p.max_words;
  document.getElementById('max-duration').value = p.max_duration;
  document.getElementById('min-duration').value = p.min_duration;
  document.getElementById('split-gap').value = p.split_gap;
  saveCaptionOpts();
  log('Preset legendas: ' + name);
}

function runPython(audioPath, model, language, opts) {
  return new Promise(function (resolve, reject) {
    var req = getNodeRequire();
    if (!req) {
      reject(new Error('Node.js indisponivel no painel CEP'));
      return;
    }
    var childProcess, path, os, fs;
    try {
      childProcess = req('child_process');
      path = req('path');
      os = req('os');
      fs = req('fs');
    } catch (eReq) {
      reject(new Error('Modulos Node: ' + eReq.message));
      return;
    }

    opts = opts || getCaptionOpts();
    var outDir = os.tmpdir();
    var args = [
      '-u', SCRIPT_PY, audioPath,
      '--model', model,
      '--language', language,
      '--output_dir', outDir,
      '--max_chars', String(opts.max_chars),
      '--max_words', String(opts.max_words),
      '--max_duration', String(opts.max_duration),
      '--min_duration', String(opts.min_duration),
      '--split_gap', String(opts.split_gap)
    ];

    log('Python spawn...');
    var child = childProcess.spawn(PYTHON_EXE, args, { windowsHide: true, env: process.env });
    var stdout = '';
    var stderr = '';
    var bufOut = '';
    var bufErr = '';

    function onChunk(isErr, buf) {
      var t = buf.toString();
      if (isErr) stderr += t; else stdout += t;
      var acc = isErr ? bufErr + t : bufOut + t;
      var parts = acc.split(/\r?\n/);
      if (isErr) bufErr = parts.pop(); else bufOut = parts.pop();
      for (var i = 0; i < parts.length; i++) handlePythonLine(parts[i]);
    }

    child.stdout.on('data', function (b) { onChunk(false, b); });
    child.stderr.on('data', function (b) { onChunk(true, b); });
    child.on('error', function (err) { reject(new Error('Python: ' + (err.message || err))); });

    child.on('close', function (code) {
      if (bufOut) handlePythonLine(bufOut);
      if (bufErr) handlePythonLine(bufErr);

      var out = stdout + '\n' + stderr;
      var srtPath = null;
      var wordsJson = null;
      var cues = 0;
      var wordCount = 0;
      var m = out.match(/SRT_PATH=(.+)/);
      if (m) srtPath = m[1].replace(/\r/g, '').trim();
      var mw = out.match(/WORDS_JSON=(.+)/);
      if (mw) wordsJson = mw[1].replace(/\r/g, '').trim();
      var m2 = out.match(/CUES=(\d+)/);
      if (m2) cues = parseInt(m2[1], 10);
      var m3 = out.match(/WORDS=(\d+)/);
      if (m3) wordCount = parseInt(m3[1], 10);

      if (!srtPath) {
        var cand = path.join(outDir, 'whisper_captions.srt');
        if (fs.existsSync(cand)) srtPath = cand;
      }
      if (!wordsJson) {
        var candW = path.join(outDir, 'whisper_words.json');
        if (fs.existsSync(candW)) wordsJson = candW;
      }

      if (code !== 0 && !srtPath && !wordsJson) {
        reject(new Error('Python exit ' + code + '. ' + (stderr || stdout).slice(-400)));
        return;
      }
      if (!wordsJson || !fs.existsSync(wordsJson)) {
        reject(new Error('words.json nao gerado — atualize whisper_transcribe.py'));
        return;
      }
      resolve({
        srtPath: srtPath,
        wordsJson: wordsJson,
        cues: cues,
        wordCount: wordCount,
        output: out
      });
    });
  });
}

function evalExt(script, timeoutMs) {
  timeoutMs = timeoutMs || 120000;
  return new Promise(function (resolve, reject) {
    if (!csInterface) { resolve(null); return; }
    var done = false;
    var timer = setTimeout(function () {
      if (!done) { done = true; reject(new Error('Timeout (' + timeoutMs + 'ms)')); }
    }, timeoutMs);
    csInterface.evalScript(script, function (result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (result === null || result === undefined || result === 'undefined') { resolve(null); return; }
      if (result === 'EvalScript error.' || result === 'EvalScript error') {
        reject(new Error('EvalScript error'));
        return;
      }
      try {
        var parsed = JSON.parse(result);
        if (parsed && parsed.error) reject(new Error(parsed.error));
        else resolve(parsed);
      } catch (e) { resolve(result); }
    });
  });
}

function buildEvalCall(fnName, args) {
  var parts = [];
  for (var i = 0; i < args.length; i++) parts.push(JSON.stringify(String(args[i])));
  return fnName + '(' + parts.join(', ') + ')';
}

function log(msg) {
  State.logLines.push('[' + new Date().toLocaleTimeString() + '] ' + msg);
  if (State.logLines.length > 400) State.logLines = State.logLines.slice(-300);
  console.log('[Whisper] ' + msg);
  var el = document.getElementById('log');
  if (el) { el.textContent = State.logLines.join('\n'); el.scrollTop = el.scrollHeight; }
}

function decodeExtPath(p) {
  try { return decodeURIComponent(String(p || '')); }
  catch (e) { return String(p || '').replace(/%20/g, ' '); }
}

function getExtPath() {
  var p = '';
  try { p = csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION); } catch (e) {}
  p = decodeExtPath(String(p || ''))
    .replace(/^file:\/\//, '').replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\');
  return p || 'C:\\Users\\PC TRABALHO\\AppData\\Roaming\\Adobe\\CEP\\extensions\\com.whisper.captions';
}

function resolveAssetPath(filename) {
  return getExtPath().replace(/\\+$/, '') + '\\assets\\' + filename;
}

function loadJsx() {
  return new Promise(function (resolve, reject) {
    if (!csInterface) { reject(new Error('CSInterface indisponivel')); return; }
    var extPath = getExtPath();
    SCRIPT_PY = resolveAssetPath('whisper_transcribe.py');
    SILENCE_PY = resolveAssetPath('detect_silences.py');
    var jsxFileFwd = (extPath.replace(/\\+$/, '') + '\\jsx\\whisper-api.jsx').replace(/\\/g, '/');
    log('JSX: ' + jsxFileFwd);
    csInterface.evalScript('try { $.evalFile("' + jsxFileFwd + '"); "OK"; } catch(e) { "ERR:"+e; }', function () {
      csInterface.evalScript('typeof obterAudioPathExt', function (t) {
        if (t === 'function') { State.jsxReady = true; log('JSX pronto'); resolve(true); }
        else reject(new Error('JSX falhou typeof=' + t));
      });
    });
  });
}

function showProgress() {
  var el = document.getElementById('progress-section');
  if (el) el.style.display = 'block';
}
function hideProgress() {
  var el = document.getElementById('progress-section');
  if (el) el.style.display = 'none';
}
function setProgress(percent, text) {
  var bar = document.getElementById('progress-bar');
  var txt = document.getElementById('progress-text');
  if (bar) bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
  if (txt) txt.textContent = text || (percent + '%');
}
function setStep(stepId, status) {
  var el = document.getElementById(stepId);
  if (el) el.className = 'step ' + status;
}
function resetSteps() {
  ['step-export', 'step-transcribe', 'step-srt', 'step-import'].forEach(function (id) {
    setStep(id, 'pending');
  });
}

// ============================================================
// Persistência no projeto
// ============================================================

function fsApi() {
  var req = getNodeRequire();
  if (!req) return null;
  try {
    return { fs: req('fs'), path: req('path') };
  } catch (e) {
    return null;
  }
}

function transcriptFileName(projName, seqName) {
  var sSeq = TranscriptCore.sanitizeFileName(seqName || 'sequence');
  var sProj = TranscriptCore.sanitizeFileName(projName || '');
  if (sProj && sProj !== sSeq && sProj !== 'untitled' && sProj !== 'sem_titulo') {
    return sProj + '_' + sSeq + '.json';
  }
  return sSeq + '.json';
}

function saveDocToProject() {
  if (!State.doc) return Promise.resolve(false);
  return evalExt(buildEvalCall('garantirPastaTranscriptExt', []), 15000).then(function (info) {
    var api = fsApi();
    if (!api) throw new Error('Node fs indisponivel');
    if (!info || !info.transcriptDir) throw new Error('Pasta do projeto indisponivel — salve o .prproj');
    var seq = State.doc.sequenceName || State.sequenceName || 'sequence';
    var proj = State.projectName || (info ? info.projectName : '');
    var fileName = transcriptFileName(proj, seq);
    var filePath = api.path.join(info.transcriptDir, fileName);
    api.fs.writeFileSync(filePath, JSON.stringify(State.doc, null, 2), 'utf8');
    State.transcriptPath = filePath;
    log('Transcript salvo: ' + filePath);
    return true;
  });
}

function loadDocFromProject(projName, seqName) {
  return evalExt(buildEvalCall('garantirPastaTranscriptExt', []), 15000).then(function (info) {
    var api = fsApi();
    if (!api || !info || !info.transcriptDir) return null;
    var pName = projName || State.projectName || (info ? info.projectName : '');
    var sName = seqName || State.sequenceName;
    var fileName = transcriptFileName(pName, sName);
    var filePath = api.path.join(info.transcriptDir, fileName);

    if (!api.fs.existsSync(filePath)) {
      // Fallback check for legacy sequence-only filename
      var fallbackPath = api.path.join(info.transcriptDir, TranscriptCore.sanitizeFileName(sName || 'sequence') + '.json');
      if (api.fs.existsSync(fallbackPath)) {
        filePath = fallbackPath;
      } else {
        return null;
      }
    }
    var raw = api.fs.readFileSync(filePath, 'utf8');
    State.doc = JSON.parse(raw);
    State.transcriptPath = filePath;
    log('Transcript carregado: ' + filePath);
    return State.doc;
  }).catch(function (e) {
    log('Load transcript: ' + e.message);
    return null;
  });
}

function readWordsJsonFile(filePath) {
  var api = fsApi();
  if (!api) throw new Error('Node fs indisponivel');
  var raw = api.fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

// ============================================================
// UI refresh
// ============================================================

function runFillerDetection() {
  if (!State.doc) {
    State.detectedFillers = [];
    State.fillerWordIds = [];
    updateFillerUI();
    return [];
  }
  var words = TranscriptCore.activeWords(State.doc);
  var Detector = (typeof FillerDetector !== 'undefined') ? FillerDetector : window.FillerDetector;
  var detected = (Detector && Detector.detectFillers) ? Detector.detectFillers(words) : [];
  State.detectedFillers = detected;
  State.fillerWordIds = detected.map(function (d) { return d.word.id; });
  updateFillerUI();
  return detected;
}

function updateFillerUI() {
  var count = State.detectedFillers ? State.detectedFillers.length : 0;
  var badge = document.getElementById('filler-count-badge');
  var btnBatch = document.getElementById('btn-remove-fillers-batch');

  if (badge) {
    badge.textContent = count;
    badge.style.display = count > 0 ? 'inline-block' : 'none';
  }
  if (btnBatch) {
    btnBatch.disabled = count === 0;
    btnBatch.textContent = 'Apagar Vícios (' + count + ')';
  }
}

function updateUndoRedoUI() {
  var btnUndo = document.getElementById('btn-undo');
  var btnRedo = document.getElementById('btn-redo');
  var mgr = State.undoRedoManager;
  if (btnUndo) btnUndo.disabled = !(mgr && mgr.canUndo());
  if (btnRedo) btnRedo.disabled = !(mgr && mgr.canRedo());
}

function performUndo() {
  if (!State.undoRedoManager || !State.undoRedoManager.canUndo() || !State.doc) return;
  var newDoc = State.undoRedoManager.undo(State.doc);
  if (newDoc) {
    State.doc = newDoc;
    if (State.doc.silences) State.silences = State.doc.silences;
    refreshTranscriptView();
    saveDocToProject().catch(function (e) { log('Save undo: ' + e.message); });
    evalExt(buildEvalCall('executarUndoExt', []), 5000).catch(function () {});
    log('Desfazer (Undo) realizado');
  }
}

function performRedo() {
  if (!State.undoRedoManager || !State.undoRedoManager.canRedo() || !State.doc) return;
  var newDoc = State.undoRedoManager.redo(State.doc);
  if (newDoc) {
    State.doc = newDoc;
    if (State.doc.silences) State.silences = State.doc.silences;
    refreshTranscriptView();
    saveDocToProject().catch(function (e) { log('Save redo: ' + e.message); });
    evalExt(buildEvalCall('executarRedoExt', []), 5000).catch(function () {});
    log('Refazer (Redo) realizado');
  }
}

function refreshTranscriptView() {
  if (!State.doc) {
    TranscriptUI.render([], []);
    document.getElementById('tx-meta').textContent = 'Sem transcrição carregada';
    updateFillerUI();
    updateUndoRedoUI();
    return;
  }
  var words = TranscriptCore.activeWords(State.doc);
  var paras = TranscriptCore.buildParagraphs(words);

  // Detect fillers for active words
  runFillerDetection();

  var showInline = true;
  var showEl = document.getElementById('sil-show-inline');
  if (showEl) showInline = !!showEl.checked;

  var renderOpts = {
    highlightLowConf: State.highlightLowConfidence,
    confThreshold: State.confidenceThreshold,
    confidenceFilter: State.confidenceFilter
  };

  TranscriptUI.render(paras, showInline ? (State.silences || []) : [], State.fillerWordIds, renderOpts);
  TranscriptUI.renderSilenceList(document.getElementById('silence-list'), State.silences || []);

  updateUndoRedoUI();

  var silN = (State.silences && State.silences.length) || 0;
  var filN = State.detectedFillers ? State.detectedFillers.length : 0;
  var meta = words.length + ' palavras · modo ' + (State.doc.mode || '?') +
    (State.doc.model ? ' · ' + State.doc.model : '') +
    (silN ? ' · ' + silN + ' silêncios VU' : '') +
    (filN ? ' · ' + filN + ' vícios detectados' : '') +
    (State.transcriptPath ? ' · ' + State.transcriptPath : '');
  document.getElementById('tx-meta').textContent = meta;
}

function fileExistsNode(p) {
  var api = fsApi();
  if (!api || !p) return false;
  try { return api.fs.existsSync(p); } catch (e) { return false; }
}

/**
 * Garante um WAV no disco para análise VU (reexporta mix se necessário).
 */
function ensureAudioForVu() {
  var pathHint = (State.doc && State.doc.audioPath) || '';
  if (pathHint && fileExistsNode(pathHint)) {
    return Promise.resolve(pathHint);
  }
  log('Áudio da transcrição sumiu — reexportando mix para VU…');
  return evalExt(buildEvalCall('exportarMixSequenceExt', []), 300000).then(function (r) {
    if (!r || !r.success || !r.audioPath) throw new Error((r && r.error) || 'Falha export mix VU');
    if (State.doc) State.doc.audioPath = r.audioPath;
    return r.audioPath;
  });
}

function runSilenceVu(audioPath) {
  return new Promise(function (resolve, reject) {
    var req = getNodeRequire();
    if (!req) { reject(new Error('Node indisponivel')); return; }
    var childProcess, path, os, fs;
    try {
      childProcess = req('child_process');
      path = req('path');
      os = req('os');
      fs = req('fs');
    } catch (e) {
      reject(e);
      return;
    }

    var minDur = parseFloat(document.getElementById('sil-min-dur').value);
    if (isNaN(minDur)) minDur = 0.4;
    var thr = parseFloat(document.getElementById('sil-threshold-db').value);
    if (isNaN(thr)) thr = -40;

    var outDir = os.tmpdir();
    var outJson = path.join(outDir, 'whisper_silences.json');
    var args = [
      '-u', SILENCE_PY, audioPath,
      '--output', outJson,
      '--min_duration', String(minDur),
      '--threshold_db', String(thr)
    ];

    log('VU: thr=' + thr + 'dB min=' + minDur + 's');
    var child = childProcess.spawn(PYTHON_EXE, args, { windowsHide: true, env: process.env });
    var stdout = '';
    var stderr = '';

    child.stdout.on('data', function (b) {
      var t = b.toString();
      stdout += t;
      t.split(/\r?\n/).forEach(function (line) {
        if (line) log('VU: ' + line);
      });
    });
    child.stderr.on('data', function (b) { stderr += b.toString(); });
    child.on('error', function (err) { reject(new Error('Python VU: ' + err.message)); });
    child.on('close', function (code) {
      var out = stdout + '\n' + stderr;
      var jsonPath = outJson;
      var m = out.match(/SILENCES_JSON=(.+)/);
      if (m) jsonPath = m[1].replace(/\r/g, '').trim();
      if (!fs.existsSync(jsonPath)) {
        reject(new Error('JSON de silêncios não gerado. exit=' + code + ' ' + (stderr || stdout).slice(-300)));
        return;
      }
      try {
        var data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        resolve({
          silences: data.silences || [],
          path: jsonPath,
          count: (data.silences || []).length,
          threshold_db: thr,
          min_duration: minDur
        });
      } catch (eParse) {
        reject(eParse);
      }
    });
  });
}

function checkSequence() {
  if (!State.jsxReady || State.isTranscribing) return;
  evalExt(buildEvalCall('verificarSequenciaExt', []), 10000).then(function (r) {
    var el = document.getElementById('seq-info');
    var btn = document.getElementById('btn-transcrever');
    if (r && r.name) {
      var seqChanged = State.sequenceName && State.sequenceName !== r.name;
      var projChanged = (State.projectName && r.projectName && State.projectName !== r.projectName) ||
                        (State.projectPath && r.projectPath && State.projectPath !== r.projectPath);

      State.sequenceName = r.name;
      if (r.projectName) State.projectName = r.projectName;
      if (r.projectPath) State.projectPath = r.projectPath;

      el.textContent = r.name + (r.frameSize ? ' · ' + r.frameSize : '');
      el.style.color = '#4caf50';
      var btnInc = document.getElementById('btn-transcribe-incremental');
      if (!State.isTranscribing) {
        btn.disabled = false;
        if (btnInc) btnInc.disabled = false;
      }
      if (seqChanged || projChanged || !State.doc) {
        loadDocFromProject(r.projectName, r.name).then(function (doc) {
          if (doc) {
            restoreSilencesFromDoc();
            refreshTranscriptView();
          } else if (seqChanged || projChanged) {
            // New project or sequence opened with no prior transcript -> clear current doc state
            State.doc = null;
            State.silences = [];
            State.selectedIds = [];
            State.detectedFillers = [];
            State.fillerWordIds = [];
            State.transcriptPath = '';
            if (State.undoRedoManager) State.undoRedoManager.clear();
            refreshTranscriptView();
            log('Novo projeto/sequência sem transcrição prévia. Estado limpo.');
          }
        });
      }
    } else {
      el.textContent = 'Nenhuma sequência ativa';
      el.style.color = '#f44336';
      btn.disabled = true;
      var btnIncErr = document.getElementById('btn-transcribe-incremental');
      if (btnIncErr) btnIncErr.disabled = true;
    }
  }).catch(function () {});
}

// ============================================================
// Tabs
// ============================================================

document.querySelectorAll('.tab').forEach(function (tab) {
  tab.addEventListener('click', function () {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
    document.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.remove('active'); });
    tab.classList.add('active');
    var id = 'panel-' + tab.getAttribute('data-tab');
    var panel = document.getElementById(id);
    if (panel) panel.classList.add('active');
  });
});

// ============================================================
// Transcript UI handlers
// ============================================================

TranscriptUI.init(document.getElementById('transcript-view'), {
  onWordClick: function (w) {
    var start = (w && w.start != null) ? w.start : 0;
    var padSec = getWordPaddingMs() / 1000.0;
    var end = (w && w.end != null) ? (w.end + padSec) : (start + 0.1);
    evalExt(buildEvalCall('setInOutPointsExt', [String(start), String(end)]), 5000).catch(function () {});
  },
  onSelectionChange: function (ids) {
    State.selectedIds = ids || [];
    if (ids && ids.length) {
      var ranges = resolveSelectedRanges();
      if (ranges && ranges.length) {
        var minStart = Infinity;
        var maxEnd = -Infinity;
        var padSec = getWordPaddingMs() / 1000.0;
        ranges.forEach(function (r) {
          if (r.start < minStart) minStart = r.start;
          var rEnd = r.kind === 'words' ? (r.end + padSec) : r.end;
          if (rEnd > maxEnd) maxEnd = rEnd;
        });
        if (minStart !== Infinity && maxEnd !== -Infinity && maxEnd > minStart) {
          evalExt(buildEvalCall('setInOutPointsExt', [String(minStart), String(maxEnd)]), 5000).catch(function () {});
        }
      }
    }
  },
  onWordEdit: function (id, text) {
    if (!State.doc) return;
    if (State.undoRedoManager) {
      State.undoRedoManager.pushState(State.doc);
    }
    TranscriptCore.setTextOverride(State.doc, id, text);
    saveDocToProject().catch(function (e) { log('Save: ' + e.message); });
  }
});

var txViewEl = document.getElementById('transcript-view');
if (txViewEl) {
  txViewEl.addEventListener('click', function (e) {
    if (e.target.closest('#btn-empty-transcrever')) {
      var btnMain = document.getElementById('btn-transcrever');
      if (btnMain && !btnMain.disabled) {
        btnMain.click();
      } else {
        log('Transcrever indisponível. Verifique se há uma sequência ativa.');
      }
    } else if (e.target.closest('#btn-empty-verificar')) {
      var btnVerif = document.getElementById('btn-verificar');
      if (btnVerif) btnVerif.click();
    } else if (e.target.closest('#btn-empty-instalar')) {
      installDependencies();
    }
  });
}
/**
 * Resolve seleção atual → lista de ranges {start,end,label}
 * (palavras e/ou silêncios VU).
 */
function resolveSelectedRanges() {
  var ranges = [];
  var ids = State.selectedIds || [];
  if ((!ids || !ids.length) && activeCtxWordId) {
    ids = [activeCtxWordId];
  }
  if (!ids || !ids.length) return ranges;

  var wordIds = [];
  var i;
  for (i = 0; i < ids.length; i++) {
    var id = ids[i];
    if (String(id).indexOf('sil_') === 0) {
      var sil = TranscriptCore.findSilenceById(State.silences, id);
      if (sil) {
        ranges.push({
          start: sil.start,
          end: sil.end,
          label: 'silêncio ' + (sil.duration ? sil.duration.toFixed(2) : '0') + 's',
          paddingMs: getSilencePaddingMs(),
          kind: 'silence'
        });
      }
    } else {
      wordIds.push(id);
    }
  }

  if (wordIds.length && State.doc) {
    var words = TranscriptCore.activeWords(State.doc);
    var selWords = words.filter(function (w) { return wordIds.indexOf(w.id) >= 0; });
    if (selWords.length) {
      selWords.sort(function (a, b) { return a.start - b.start; });
      var padSec = getWordPaddingMs() / 1000.0;
      var wStart = selWords[0].start;
      var wEnd = selWords[selWords.length - 1].end + padSec;
      ranges.push({
        start: wStart,
        end: wEnd,
        label: selWords.length === 1 ? '1 palavra' : (selWords.length + ' palavras'),
        paddingMs: getWordPaddingMs(),
        kind: 'words',
        wordIds: selWords.map(function (w) { return w.id; })
      });
    }
  }

  return ranges;
}

function applyLocalAfterRipple(cs, ce) {
  if (State.doc) {
    TranscriptCore.applyRippleToDoc(State.doc, cs, ce);
  }
  State.silences = TranscriptCore.applyRippleToSilences(State.silences, cs, ce);
  if (State.doc) State.doc.silences = State.silences;
}

/**
 * Executa Ripple Delete ou Lift de uma lista de ranges (via batch instantâneo).
 */
function isLinkedSelectionEnabled() {
  var toggleEl = document.getElementById('toggle-linked-selection');
  return toggleEl ? !!toggleEl.checked : true;
}

function executeMultiRangeTimelineCut(ranges, label, actionType) {
  if (!ranges || !ranges.length) {
    log('Nada para processar');
    return Promise.resolve({ totalRemoved: 0, failed: 0, ok: 0, reason: 'empty' });
  }
  if (!State.doc) {
    log('Sem transcript carregado');
    return Promise.resolve({ totalRemoved: 0, failed: 0, ok: 0, reason: 'no_doc' });
  }

  var action = actionType || 'ripple';
  var isLift = (action === 'lift');
  var actionName = isLift ? 'Levantar (Lift)' : 'Apagar (Ripple Delete)';

  if (State.undoRedoManager && State.doc) {
    State.undoRedoManager.pushState(State.doc);
  }

  var ordered = ranges.slice().sort(function (a, b) { return b.start - a.start; });
  log((label || actionName) + ': iniciando corte de ' + ordered.length + ' item(ns)');

  var status = document.getElementById('silence-status');
  if (status) status.textContent = actionName + ': ' + ordered.length + ' item(ns)…';

  var payload = {
    includeLinkedVideo: isLinkedSelectionEnabled(),
    audioTracks: [1],
    videoTracks: isLinkedSelectionEnabled() ? [1] : []
  };

  var formattedRanges = ordered.map(function (rg) {
    var padMs = rg.paddingMs != null ? rg.paddingMs : getSilencePaddingMs();
    var snapMode = rg.kind === 'words' ? 'in' : 'out';
    return {
      start: rg.start,
      end: rg.end,
      paddingMs: padMs,
      snapMode: snapMode
    };
  });

  return evalExt(buildEvalCall('executarBatchRangesExt', [
    JSON.stringify(formattedRanges),
    action,
    JSON.stringify(payload)
  ]), 60000).then(function (res) {
    log('Resposta JSX corte: ' + JSON.stringify(res));

    if (res && res.error) {
      log('ERRO no corte JSX: ' + res.error);
      if (status) status.textContent = 'Erro: ' + res.error;
      return { totalRemoved: 0, failed: ordered.length, ok: 0, error: res.error };
    }

    if (State.doc && !State.doc.edits) State.doc.edits = {};
    if (State.doc && !State.doc.edits.deletedWordIds) State.doc.edits.deletedWordIds = [];

    ordered.forEach(function (rg) {
      if (rg.kind === 'words' && rg.wordIds && State.doc) {
        rg.wordIds.forEach(function (wId) {
          if (State.doc.edits.deletedWordIds.indexOf(wId) === -1) {
            State.doc.edits.deletedWordIds.push(wId);
          }
        });
      }
      if (!isLift) {
        applyLocalAfterRipple(rg.start, rg.end);
      }
    });

    State.selectedIds = [];
    if (TranscriptUI && TranscriptUI.clearSelection) TranscriptUI.clearSelection();
    refreshTranscriptView();
    saveDocToProject().catch(function (eSave) {
      log('Save pos-cut: ' + (eSave && eSave.message ? eSave.message : eSave));
    });

    var okCount = (res && res.ok != null) ? res.ok : ordered.length;
    log(actionName + ' concluído com sucesso (' + okCount + ' cortes)');
    return { totalRemoved: okCount, failed: 0, ok: okCount };
  }).catch(function (err) {
    var em = (err && err.message) ? err.message : String(err);
    log('ERRO ao executar corte: ' + em);
    return { totalRemoved: 0, failed: ordered.length, ok: 0, error: em };
  });
}

// ponytail: Clean, zero-abstraction ripple delete execution
function doRippleDeleteSelection() {
  log('Ação: Clique em Apagar / Ripple Delete');
  var ranges = resolveSelectedRanges();
  if (!ranges.length && activeCtxWordId) {
    State.selectedIds = [activeCtxWordId];
    ranges = resolveSelectedRanges();
  }
  if (!ranges.length) {
    log('Nenhum item selecionado para apagar');
    return;
  }

  var minStart = Infinity;
  var maxEnd = -Infinity;
  ranges.forEach(function (r) {
    if (r.start < minStart) minStart = r.start;
    if (r.end > maxEnd) maxEnd = r.end;
  });

  log('In/Out: ' + minStart.toFixed(3) + 's até ' + maxEnd.toFixed(3) + 's');

  evalExt(buildEvalCall('setInOutPointsExt', [String(minStart), String(maxEnd)]), 5000)
    .then(function () {
      return evalExt(buildEvalCall('executarRippleDeleteSelecaoAtualExt', []), 10000);
    })
    .then(function (res) {
      log('Resultado extract: ' + JSON.stringify(res));

      if (State.doc && !State.doc.edits) State.doc.edits = {};
      if (State.doc && !State.doc.edits.deletedWordIds) State.doc.edits.deletedWordIds = [];

      ranges.forEach(function (rg) {
        if (rg.kind === 'words' && rg.wordIds && State.doc) {
          rg.wordIds.forEach(function (wId) {
            if (State.doc.edits.deletedWordIds.indexOf(wId) === -1) {
              State.doc.edits.deletedWordIds.push(wId);
            }
          });
        }
        applyLocalAfterRipple(rg.start, rg.end);
      });

      State.selectedIds = [];
      if (TranscriptUI && TranscriptUI.clearSelection) TranscriptUI.clearSelection();
      refreshTranscriptView();
      saveDocToProject().catch(function () {});
      log('Ripple Delete concluído!');
    })
    .catch(function (err) {
      log('ERRO no Ripple Delete: ' + (err.message || err));
    });
}

// ponytail: Clean, zero-abstraction lift execution
function doLiftSelection() {
  log('Ação: Clique em Levantar / Lift');
  try {
    var ranges = resolveSelectedRanges();
    if (!ranges.length && activeCtxWordId) {
      State.selectedIds = [activeCtxWordId];
      ranges = resolveSelectedRanges();
    }
    if (!ranges.length) {
      log('Nenhum item selecionado para levantar');
      return;
    }

    var minStart = Infinity;
    var maxEnd = -Infinity;
    ranges.forEach(function (r) {
      if (r.start < minStart) minStart = r.start;
      if (r.end > maxEnd) maxEnd = r.end;
    });

    log('In/Out (Lift): ' + minStart.toFixed(3) + 's até ' + maxEnd.toFixed(3) + 's');

    evalExt(buildEvalCall('setInOutPointsExt', [String(minStart), String(maxEnd)]), 5000)
      .then(function () {
        return evalExt(buildEvalCall('executarLiftSelecaoAtualExt', []), 10000);
      })
      .then(function (res) {
        log('Resultado lift: ' + JSON.stringify(res));

        if (State.doc && !State.doc.edits) State.doc.edits = {};
        if (State.doc && !State.doc.edits.deletedWordIds) State.doc.edits.deletedWordIds = [];

        ranges.forEach(function (rg) {
          if (rg.kind === 'words' && rg.wordIds && State.doc) {
            rg.wordIds.forEach(function (wId) {
              if (State.doc.edits.deletedWordIds.indexOf(wId) === -1) {
                State.doc.edits.deletedWordIds.push(wId);
              }
            });
          }
        });

        State.selectedIds = [];
        if (TranscriptUI && TranscriptUI.clearSelection) TranscriptUI.clearSelection();
        refreshTranscriptView();
        saveDocToProject().catch(function () {});
        log('Lift (Subir clipe para Track 2) concluído!');
      })
      .catch(function (err) {
        log('ERRO no Lift: ' + (err.message || err));
      });
  } catch (eLift) {
    log('EXCEÇÃO no Lift: ' + (eLift.message || eLift));
  }
}

['btn-delete', 'btn-lift'].forEach(function (id) {
  var el = document.getElementById(id);
  if (el) {
    el.addEventListener('mousedown', function (e) {
      e.preventDefault();
    });
  }
});

document.getElementById('btn-delete').addEventListener('click', doRippleDeleteSelection);

var btnLiftEl = document.getElementById('btn-lift');
if (btnLiftEl) {
  btnLiftEl.addEventListener('click', doLiftSelection);
}

document.getElementById('transcript-view').addEventListener('keydown', function (ev) {
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    ev.preventDefault();
    if (ev.shiftKey) {
      doLiftSelection();
    } else {
      doRippleDeleteSelection();
    }
  }
});

// ============================================================
// Custom Context Menu (Menu do Botão Direito no Texto)
// ============================================================

document.addEventListener('contextmenu', function (e) {
  e.preventDefault();
});

var ctxMenuEl = document.getElementById('tx-context-menu');
var activeCtxWordId = null;

function hideContextMenu() {
  if (ctxMenuEl) ctxMenuEl.style.display = 'none';
}

document.addEventListener('click', hideContextMenu);
document.addEventListener('scroll', hideContextMenu, true);

var txViewContainer = document.getElementById('transcript-view');
if (txViewContainer) {
  txViewContainer.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    var twEl = e.target.closest('.tw');
    if (!twEl) {
      hideContextMenu();
      return;
    }

    var wId = twEl.getAttribute('data-id');
    if (wId) {
      activeCtxWordId = wId;
      if (!State.selectedIds || State.selectedIds.indexOf(wId) === -1) {
        State.selectedIds = [wId];
        if (TranscriptUI && TranscriptUI.setSelectedIds) {
          TranscriptUI.setSelectedIds([wId]);
        }
      }
    }

    if (ctxMenuEl) {
      ctxMenuEl.style.display = 'block';
      var x = Math.min(e.clientX, window.innerWidth - 220);
      var y = Math.min(e.clientY, window.innerHeight - 200);
      ctxMenuEl.style.left = x + 'px';
      ctxMenuEl.style.top = y + 'px';
    }
  });
}

function handleCtxAction(action) {
  hideContextMenu();
  if (activeCtxWordId) {
    if (!State.selectedIds || !State.selectedIds.length || State.selectedIds.indexOf(activeCtxWordId) === -1) {
      State.selectedIds = [activeCtxWordId];
      if (TranscriptUI && TranscriptUI.setSelectedIds) {
        TranscriptUI.setSelectedIds([activeCtxWordId]);
      }
    }
  }

  if (action === 'delete') {
    doRippleDeleteSelection();
  } else if (action === 'lift') {
    doLiftSelection();
  } else if (action === 'edit') {
    var wordIdToEdit = activeCtxWordId;
    if (wordIdToEdit && State.doc) {
      var words = TranscriptCore.activeWords(State.doc);
      var targetW = words.find(function (w) { return w.id === wordIdToEdit; });
      var curText = targetW ? targetW.word : '';
      setTimeout(function () {
        var newText = window.prompt('Editar texto da palavra:', curText);
        if (newText !== null && newText.trim()) {
          if (State.undoRedoManager) State.undoRedoManager.pushState(State.doc);
          TranscriptCore.setTextOverride(State.doc, wordIdToEdit, newText.trim());
          refreshTranscriptView();
          saveDocToProject().catch(function () {});
        }
      }, 50);
    }
  } else if (action === 'inout') {
    if (State.selectedIds && State.selectedIds.length) {
      var ranges = resolveSelectedRanges();
      if (ranges && ranges.length) {
        var minStart = Infinity;
        var maxEnd = -Infinity;
        var padSec = getWordPaddingMs() / 1000.0;
        ranges.forEach(function (r) {
          if (r.start < minStart) minStart = r.start;
          var rEnd = r.kind === 'words' ? (r.end + padSec) : r.end;
          if (rEnd > maxEnd) maxEnd = rEnd;
        });
        if (minStart !== Infinity && maxEnd !== -Infinity && maxEnd > minStart) {
          evalExt(buildEvalCall('setInOutPointsExt', [String(minStart), String(maxEnd)]), 5000).catch(function () {});
        }
      }
    }
  } else if (action === 'filler') {
    if (activeCtxWordId && State.doc) {
      var words = TranscriptCore.activeWords(State.doc);
      var targetW = words.find(function (w) { return w.id === activeCtxWordId; });
      if (targetW) {
        targetW.isFiller = !targetW.isFiller;
        refreshTranscriptView();
      }
    }
  }
}

var ctxMap = [
  { id: 'ctx-ripple-delete', action: 'delete' },
  { id: 'ctx-lift', action: 'lift' },
  { id: 'ctx-edit-word', action: 'edit' },
  { id: 'ctx-set-in-out', action: 'inout' },
  { id: 'ctx-toggle-filler', action: 'filler' }
];

ctxMap.forEach(function (item) {
  var el = document.getElementById(item.id);
  if (el) {
    el.addEventListener('mousedown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      handleCtxAction(item.action);
    });
    el.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      handleCtxAction(item.action);
    });
  }
});

document.getElementById('search-input').addEventListener('input', function () {
  var q = (document.getElementById('search-input').value || '').trim().toLowerCase();
  var nodes = document.querySelectorAll('#transcript-view .tw');
  var i;
  for (i = 0; i < nodes.length; i++) {
    var t = (nodes[i].textContent || '').toLowerCase();
    if (q && t.indexOf(q) >= 0) nodes[i].classList.add('tx-highlight-search');
    else nodes[i].classList.remove('tx-highlight-search');
  }
});

// ============================================================
// Silêncios
// ============================================================

document.getElementById('btn-scan-silences').addEventListener('click', function () {
  var btn = document.getElementById('btn-scan-silences');
  var status = document.getElementById('silence-status');
  if (!State.doc) {
    log('Transcreva antes de analisar silêncios');
    if (status) status.textContent = 'Transcreva a sequência primeiro.';
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Analisando…';
  if (status) status.textContent = 'Lendo áudio e calculando RMS…';

  ensureAudioForVu()
    .then(function (audioPath) {
      log('VU áudio: ' + audioPath);
      return runSilenceVu(audioPath);
    })
    .then(function (r) {
      State.silences = r.silences || [];
      if (State.doc) {
        State.doc.silences = State.silences;
        State.doc.silenceOpts = {
          minDuration: r.min_duration,
          thresholdDb: r.threshold_db,
          source: 'vu_rms'
        };
      }
      refreshTranscriptView();
      saveDocToProject().catch(function () {});
      log('VU: ' + r.count + ' silêncios');
      if (status) {
        status.textContent = r.count + ' silêncios (thr ' + r.threshold_db + ' dB, min ' +
          r.min_duration + 's). Ajuste e analise de novo se precisar.';
      }
      btn.disabled = false;
      btn.textContent = 'Analisar VU';
    })
    .catch(function (e) {
      log('ERRO VU: ' + e.message);
      if (status) status.textContent = 'Erro: ' + e.message;
      btn.disabled = false;
      btn.textContent = 'Analisar VU';
    });
});

// recarrega silêncios salvos no doc
function restoreSilencesFromDoc() {
  if (State.doc && State.doc.silences && State.doc.silences.length) {
    State.silences = State.doc.silences;
  }
}

document.getElementById('btn-remove-silences').addEventListener('click', function () {
  var ranges = TranscriptUI.getCheckedSilences(document.getElementById('silence-list'));
  if (!ranges.length) {
    // fallback: silêncios selecionados no texto
    ranges = resolveSelectedRanges().filter(function (r) {
      return r.label && String(r.label).indexOf('silêncio') >= 0;
    });
  }
  if (!ranges.length) {
    log('Nenhum silêncio marcado — marque os checkboxes ou clique nos badges ⏸');
    var st = document.getElementById('silence-status');
    if (st) st.textContent = 'Marque os checkboxes na lista (ou use Remover TODOS).';
    return;
  }
  if (!State.doc) return;
  rippleDeleteRanges(ranges.map(function (r) {
    return {
      start: r.start,
      end: r.end,
      label: r.label || 'silêncio',
      paddingMs: getSilencePaddingMs(),
      kind: 'silence'
    };
  }), 'Silêncios selecionados');
});

document.getElementById('btn-remove-all-silences').addEventListener('click', function () {
  if (!State.silences || !State.silences.length) {
    log('Nenhum silêncio VU na lista — rode Analisar VU primeiro');
    return;
  }
  var n = State.silences.length;
  var totalDur = State.silences.reduce(function (a, s) { return a + (s.duration || 0); }, 0);
  var ok = window.confirm(
    'Remover TODOS os ' + n + ' silêncios com ripple delete?\n\n' +
    'Tempo total ≈ ' + totalDur.toFixed(1) + 's\n' +
    'Áudio + B-roll no range serão cortados.\n' +
    'Isso não dá pra desfazer fácil pelo painel (use Ctrl+Z no Premiere).'
  );
  if (!ok) return;

  var ranges = State.silences.map(function (s) {
    return {
      start: s.start,
      end: s.end,
      label: 'sil ' + (s.duration || 0).toFixed(2) + 's',
      paddingMs: getSilencePaddingMs(),
      kind: 'silence'
    };
  });
  rippleDeleteRanges(ranges, 'AUTO silêncios', 'ripple').then(function (acc) {
    if (acc && acc.ok > 0) {
      if (!State.silences.length) {
        var st = document.getElementById('silence-status');
        if (st) st.textContent = 'Todos os silêncios processados. Timeline enxugada.';
      }
    }
  });
});

var btnLiftSilencesEl = document.getElementById('btn-lift-silences');
if (btnLiftSilencesEl) {
  btnLiftSilencesEl.addEventListener('click', function () {
    var ranges = TranscriptUI.getCheckedSilences(document.getElementById('silence-list'));
    if (!ranges.length) {
      ranges = resolveSelectedRanges().filter(function (r) {
        return r.label && String(r.label).indexOf('silêncio') >= 0;
      });
    }
    if (!ranges.length) {
      log('Nenhum silêncio marcado para levantar');
      var st = document.getElementById('silence-status');
      if (st) st.textContent = 'Marque os checkboxes na lista (ou use Levantar TODOS).';
      return;
    }
    if (!State.doc) return;
    rippleDeleteRanges(ranges.map(function (r) {
      return {
        start: r.start,
        end: r.end,
        label: r.label || 'silêncio',
        paddingMs: getSilencePaddingMs(),
        kind: 'silence'
      };
    }), 'Levantar silêncios selecionados', 'lift');
  });
}

var btnLiftAllSilencesEl = document.getElementById('btn-lift-all-silences');
if (btnLiftAllSilencesEl) {
  btnLiftAllSilencesEl.addEventListener('click', function () {
    if (!State.silences || !State.silences.length) {
      log('Nenhum silêncio VU na lista');
      return;
    }
    var ranges = State.silences.map(function (s) {
      return {
        start: s.start,
        end: s.end,
        label: 'sil ' + (s.duration || 0).toFixed(2) + 's',
        paddingMs: getSilencePaddingMs(),
        kind: 'silence'
      };
    });
    rippleDeleteRanges(ranges, 'Levantar TODOS os silêncios', 'lift');
  });
}

// ============================================================
// Transcrever
// ============================================================

function setEmptyStatus(msg, type) {
  var el = document.getElementById('tx-empty-status');
  if (el) {
    el.style.display = 'block';
    el.className = 'tx-empty-status' + (type ? ' ' + type : '');
    el.textContent = msg;
  }
}

function installDependencies() {
  setEmptyStatus('⚡ Instalando dependências (pip install openai-whisper faster-whisper)... Veja o Log.', '');
  var modal = document.getElementById('log-modal');
  if (modal) modal.style.display = 'flex';

  var req = getNodeRequire();
  if (!req) {
    log('Node.js indisponível para instalação automática.');
    setEmptyStatus('Erro: Node.js indisponível.', 'error');
    return;
  }
  var cp;
  try { cp = req('child_process'); } catch (eCp) { cp = null; }
  if (!cp) {
    log('Módulo child_process indisponível.');
    setEmptyStatus('Erro: Módulo child_process indisponível.', 'error');
    return;
  }
  log('=== Instalando Dependências Python / Whisper ===');
  log('Buscando ambiente Python...');

  evalExt(buildEvalCall('verificarDependenciasExt', []), 10000).then(function (r) {
    var pythonPath = (r && r.pythonFound && r.pythonPath) ? r.pythonPath : 'python';
    log('Usando Python: ' + pythonPath);
    log('Executando pip install (openai-whisper, faster-whisper, ffmpeg-python)...');

    var child = cp.spawn(pythonPath, ['-m', 'pip', 'install', '--upgrade', 'pip', 'openai-whisper', 'faster-whisper', 'ffmpeg-python'], { shell: true });

    child.stdout.on('data', function (data) {
      var txt = String(data).trim();
      if (txt) {
        log('[pip] ' + txt);
        setEmptyStatus('Instalando: ' + txt.substring(0, 80), '');
      }
    });
    child.stderr.on('data', function (data) {
      var txt = String(data).trim();
      if (txt) log('[pip] ' + txt);
    });
    child.on('close', function (code) {
      if (code === 0) {
        log('=== Dependências instaladas com SUCESSO! ===');
        setEmptyStatus('✅ Dependências instaladas com SUCESSO! Você já pode transcrever.', 'success');
      } else {
        log('Pip finalizou com código: ' + code);
        setEmptyStatus('❌ Erro na instalação (código ' + code + '). Veja o Log.', 'error');
      }
      evalExt(buildEvalCall('verificarDependenciasExt', []), 15000).catch(function () {});
    });
  }).catch(function (e) {
    log('Erro ao instalar dependências: ' + e.message);
    setEmptyStatus('Erro: ' + e.message, 'error');
  });
}

var btnInstalarDepsEl = document.getElementById('btn-instalar-deps');
if (btnInstalarDepsEl) {
  btnInstalarDepsEl.addEventListener('click', installDependencies);
}

function checkDependenciesWithUI() {
  if (!State.jsxReady) return;
  setEmptyStatus('🔍 Verificando dependências no sistema...', '');
  var modal = document.getElementById('log-modal');
  if (modal) modal.style.display = 'flex';

  log('=== Verificando Dependências ===');
  log('Node: ' + (getNodeRequire() ? 'OK' : 'FALHOU'));
  evalExt(buildEvalCall('verificarDependenciasExt', []), 15000).then(function (r) {
    if (!r) return;
    log('Python: ' + (r.pythonFound ? 'OK (' + r.pythonPath + ')' : 'NÃO ENCONTRADO'));
    log('Script: ' + (r.scriptFound ? 'OK (' + r.scriptPath + ')' : 'NÃO ENCONTRADO'));
    log('Modelos: ' + ((r.models || []).join(', ') || 'nenhum em cache'));

    if (r.pythonFound && r.scriptFound) {
      setEmptyStatus('✅ Python (' + (r.pythonVersion || 'OK') + ') e Script encontrados. Pronto para transcrever!', 'success');
    } else if (!r.pythonFound) {
      setEmptyStatus('⚠️ Python não encontrado. Clique em "Instalar dependências".', 'error');
    } else if (!r.scriptFound) {
      setEmptyStatus('⚠️ Script de transcrição não encontrado.', 'error');
    }
  }).catch(function (e) {
    log('ERRO: ' + e.message);
    setEmptyStatus('Erro ao verificar: ' + e.message, 'error');
  });
}

document.getElementById('btn-verificar').addEventListener('click', checkDependenciesWithUI);

document.getElementById('btn-transcrever').addEventListener('click', function () {
  if (State.isTranscribing || !State.jsxReady) return;
  State.isTranscribing = true;
  var btn = document.getElementById('btn-transcrever');
  btn.disabled = true;
  btn.textContent = 'Transcrevendo…';

  var model = document.getElementById('model-select').value;
  var language = document.getElementById('language-select').value;
  var audioMode = document.getElementById('audio-mode').value;
  var doImport = document.getElementById('import-srt').checked;
  var opts = getCaptionOpts();
  saveCaptionOpts();

  resetSteps();
  showProgress();
  setProgress(3, 'Obtendo áudio…');
  setStep('step-export', 'active');
  log('=== Transcrição TBE === ' + model + ' / ' + language + ' / mode=' + audioMode);

  evalExt(buildEvalCall('diagnosticarTimecodeExt', []), 5000)
    .then(function (diag) {
      if (diag && diag.success) {
        log('DIAG: Seq="' + diag.sequenceName + '" zeroPoint=' + (diag.zeroPointSec || 0).toFixed(3) + 's' +
            ' In=' + (diag.inPointSec != null ? diag.inPointSec.toFixed(3) + 's' : 'none') +
            ' Out=' + (diag.outPointSec != null ? diag.outPointSec.toFixed(3) + 's' : 'none') +
            ' Playhead=' + (diag.playheadSec || 0).toFixed(3) + 's');
        if (diag.audioClips && diag.audioClips.length) {
          diag.audioClips.forEach(function (c) {
            log('  AudioClip [' + c.track + '.' + c.clipIndex + '] "' + c.name + '" start=' + c.startSec.toFixed(3) + 's in=' + c.inPointSec.toFixed(3) + 's out=' + c.outPointSec.toFixed(3) + 's dur=' + c.durationSec.toFixed(3) + 's');
          });
        }
      }
    })
    .catch(function (eD) { log('DIAG error: ' + (eD.message || eD)); });

  var audioPath = null;
  var pyResult = null;

  var audioPromise;
  if (audioMode === 'mix') {
    audioPromise = evalExt(buildEvalCall('exportarMixSequenceExt', []), 300000);
  } else {
    audioPromise = evalExt(buildEvalCall('obterAudioPathModeExt', ['source']), 120000);
  }

  audioPromise
    .then(function (r) {
      if (!r || !r.success || !r.audioPath) throw new Error((r && r.error) || 'Sem áudio');
      setStep('step-export', 'done');
      setProgress(15, 'Áudio OK');
      audioPath = r.audioPath;
      log('Áudio: ' + r.audioPath + ' (' + (r.method || audioMode) + ')');
      if (r.warning) log('AVISO: ' + r.warning);
      setStep('step-transcribe', 'active');
      setProgress(20, 'Whisper…');
      return runPython(r.audioPath, model, language, opts);
    })
    .then(function (r) {
      pyResult = r;
      setStep('step-transcribe', 'done');
      setStep('step-srt', 'done');
      setProgress(82, 'Carregando words…');
      log('Words: ' + r.wordsJson + ' | SRT: ' + r.srtPath + ' | cues=' + (r.cues || '?'));

      var wordsData = readWordsJsonFile(r.wordsJson);
      State.doc = TranscriptCore.loadFromWordsJson(wordsData, {
        mode: audioMode === 'mix' ? 'sequence_mix' : 'source',
        sequenceName: State.sequenceName,
        model: model,
        language: language,
        srtPath: r.srtPath || '',
        audioPath: audioPath || ''
      });
      State.silences = [];
      refreshTranscriptView();
      return saveDocToProject();
    })
    .then(function () {
      if (!doImport || !pyResult || !pyResult.srtPath) {
        setStep('step-import', 'done');
        setProgress(100, 'Concluído (sem import SRT)');
        return { skipped: true };
      }
      setStep('step-import', 'active');
      setProgress(90, 'Importando legendas…');
      return evalExt(buildEvalCall('importarLegendasExt', [pyResult.srtPath]), 90000);
    })
    .then(function (r) {
      if (r && r.skipped) {
        log('Import SRT pulado');
      } else {
        setStep('step-import', r && r.success === false ? 'error' : 'done');
        var msg = (r && r.success === false) ? 'Import parcial' : 'Import OK';
        if (r && r.modo) msg += ' | ' + r.modo;
        if (r && r.cuesOnDisk != null) msg += ' | ' + r.cuesOnDisk + ' cues';
        log(msg);
      }
      setProgress(100, 'Concluído!');
      log('=== Fim ===');
      btn.disabled = false;
      btn.textContent = 'Transcrever';
      State.isTranscribing = false;
      setTimeout(hideProgress, 2500);
    })
    .catch(function (e) {
      setProgress(0, 'Erro');
      ['step-export', 'step-transcribe', 'step-srt', 'step-import'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el && el.classList.contains('active')) el.className = 'step error';
      });
      log('ERRO: ' + e.message);
      btn.disabled = false;
      btn.textContent = 'Transcrever';
      State.isTranscribing = false;
    });
});

document.getElementById('btn-reload').addEventListener('click', function () {
  loadDocFromProject(State.sequenceName).then(function (doc) {
    if (doc) {
      restoreSilencesFromDoc();
      refreshTranscriptView();
      log('Recarregado');
    } else {
      log('Nenhum JSON na pasta do projeto');
      State.silences = [];
      refreshTranscriptView();
    }
  });
});

var silShowEl = document.getElementById('sil-show-inline');
if (silShowEl) {
  silShowEl.addEventListener('change', function () { refreshTranscriptView(); });
}

document.getElementById('btn-export-txt').addEventListener('click', function () {
  if (!State.doc) { log('Sem doc'); return; }
  var words = TranscriptCore.activeWords(State.doc);
  var paras = TranscriptCore.buildParagraphs(words);
  var lines = paras.map(function (p) {
    return p.map(function (w) { return w.text; }).join(' ');
  });
  var text = lines.join('\n\n');
  var api = fsApi();
  if (!api) { log(text); return; }
  evalExt(buildEvalCall('garantirPastaTranscriptExt', []), 10000).then(function (info) {
    if (!info || !info.transcriptDir) throw new Error('Salve o projeto');
    var fp = api.path.join(info.transcriptDir, TranscriptCore.sanitizeFileName(State.sequenceName) + '.txt');
    api.fs.writeFileSync(fp, text, 'utf8');
    log('TXT salvo: ' + fp);
  }).catch(function (e) { log('Export TXT: ' + e.message); });
});

var srtBtn = document.getElementById('btn-export-srt');
if (srtBtn) {
  srtBtn.addEventListener('click', function () {
    if (!State.doc) { log('Sem doc'); return; }
    var words = TranscriptCore.activeWords(State.doc);
    var opts = getCaptionOpts();
    var srtContent = TranscriptCore.wordsToSrt(words, opts);
    var api = fsApi();
    if (!api) { log(srtContent); return; }
    evalExt(buildEvalCall('garantirPastaTranscriptExt', []), 10000).then(function (info) {
      if (!info || !info.transcriptDir) throw new Error('Salve o projeto');
      var fp = api.path.join(info.transcriptDir, TranscriptCore.sanitizeFileName(State.sequenceName) + '.srt');
      api.fs.writeFileSync(fp, srtContent, 'utf8');
      log('SRT salvo: ' + fp);
    }).catch(function (e) { log('Export SRT: ' + e.message); });
  });
}

// ============================================================
// Poll playhead + fingerprint
// ============================================================

function pollTimeline() {
  if (!State.jsxReady || State.isTranscribing || State.pollBusy) return;
  State.pollBusy = true;
  evalExt(buildEvalCall('getSequenceFingerprintExt', []), 8000)
    .then(function (fp) {
      if (!fp || !fp.name) {
        State.pollBusy = false;
        return;
      }
      // playhead highlight
      if (State.doc) {
        var words = TranscriptCore.activeWords(State.doc);
        var w = TranscriptCore.wordAtTime(words, fp.playhead || 0);
        TranscriptUI.setActiveWord(w ? w.id : null);
      }

      if (State.internalEdit) {
        State.lastFingerprint = fp.fingerprint || '';
        State.lastDuration = fp.duration || 0;
        State.pollBusy = false;
        return;
      }

      if (State.lastFingerprint && fp.fingerprint && fp.fingerprint !== State.lastFingerprint) {
        log('Timeline mudou (fingerprint)');
        if (State.doc) {
          var res = TranscriptCore.resyncAfterExternalEdit(
            State.doc,
            fp.duration,
            State.lastDuration
          );
          State.doc = res.doc;
          if (res.confidence === 'low') {
            document.getElementById('tx-meta').textContent =
              (document.getElementById('tx-meta').textContent || '') +
              ' · ⚠ ' + (res.note || 'Re-transcrever recomendado');
          }
          refreshTranscriptView();
          saveDocToProject().catch(function () {});
        }
      }
      State.lastFingerprint = fp.fingerprint || '';
      State.lastDuration = fp.duration || 0;
      State.pollBusy = false;
    })
    .catch(function () { State.pollBusy = false; });
}

// ============================================================
// Boot
// ============================================================

// ============================================================
// Boot & Manager Initialization
// ============================================================

(function initManagers() {
  var TrackMgr = (typeof TrackSelectionManager === 'function')
    ? TrackSelectionManager
    : (window.TrackSelectionManager || {}).TrackSelectionManager || (typeof TrackSelectionManager !== 'undefined' ? TrackSelectionManager : null);
  var ModesObj = (typeof MODES !== 'undefined') ? MODES : (window.MODES || (TrackMgr ? TrackMgr.MODES : null));
  var initialTrackMode = (ModesObj && ModesObj.AUDIO_ONLY) ? ModesObj.AUDIO_ONLY : 'AUDIO_ONLY';
  if (typeof TrackMgr === 'function') {
    State.trackSelectionManager = new TrackMgr(initialTrackMode);
  }

  var UndoMgr = (typeof UndoRedoManager === 'function')
    ? UndoRedoManager
    : (window.UndoRedoManager || {}).UndoRedoManager || (typeof UndoRedoManager !== 'undefined' ? UndoRedoManager : null);
  if (typeof UndoMgr === 'function') {
    State.undoRedoManager = new UndoMgr();
  }

  var ConfFilterMod = (typeof ConfidenceFilter !== 'undefined')
    ? ConfidenceFilter
    : (window.ConfidenceFilter || {});
  var ConfFilterClass = (typeof ConfFilterMod.ConfidenceFilter === 'function')
    ? ConfFilterMod.ConfidenceFilter
    : (typeof ConfFilterMod === 'function' ? ConfFilterMod : null);
  if (typeof ConfFilterClass === 'function') {
    State.confidenceFilter = new ConfFilterClass(0.7);
  }

  var IncMergeMod = (typeof IncrementalMerge !== 'undefined')
    ? IncrementalMerge
    : (window.IncrementalMerge || {});
  var IncMergeMgr = (typeof IncMergeMod.IncrementalMergeManager === 'function')
    ? IncMergeMod.IncrementalMergeManager
    : (typeof IncMergeMod === 'function' ? IncMergeMod : null);
  if (typeof IncMergeMgr === 'function') {
    State.incrementalMergeManager = new IncMergeMgr();
  } else if (IncMergeMod) {
    State.incrementalMergeManager = IncMergeMod;
  }
})();

log('Whisper Transcript TBE. Node=' + (getNodeRequire() ? 'sim' : 'nao'));
loadCaptionOpts();
TranscriptUI.render([], []);

document.querySelectorAll('.chip[data-preset]').forEach(function (btn) {
  btn.addEventListener('click', function () { applyPreset(btn.getAttribute('data-preset')); });
});
['max-chars', 'max-words', 'max-duration', 'min-duration', 'split-gap', 'cut-padding-ms', 'audio-mode', 'import-srt'].forEach(function (id) {
  var el = document.getElementById(id);
  if (el) el.addEventListener('change', saveCaptionOpts);
});

// Event Listeners for Milestone 3 (Undo/Redo & Low Confidence Highlighting)
var btnUndoEl = document.getElementById('btn-undo');
if (btnUndoEl) {
  btnUndoEl.addEventListener('click', performUndo);
}

var btnRedoEl = document.getElementById('btn-redo');
if (btnRedoEl) {
  btnRedoEl.addEventListener('click', performRedo);
}

var thresholdInputEl = document.getElementById('input-conf-threshold');
if (thresholdInputEl) {
  var onThresholdChange = function () {
    var val = parseFloat(thresholdInputEl.value);
    if (!isNaN(val)) {
      val = Math.max(0, Math.min(1, val));
      State.confidenceThreshold = val;
      if (State.confidenceFilter) {
        State.confidenceFilter.setCustomThreshold(val);
      }
      refreshTranscriptView();
    }
  };
  thresholdInputEl.addEventListener('change', onThresholdChange);
  thresholdInputEl.addEventListener('input', onThresholdChange);
}

var toggleHighlightConfEl = document.getElementById('toggle-highlight-low-conf');
if (toggleHighlightConfEl) {
  toggleHighlightConfEl.addEventListener('change', function () {
    State.highlightLowConfidence = !!toggleHighlightConfEl.checked;
    refreshTranscriptView();
  });
}

// Register keyboard shortcuts (Ctrl+Z, Ctrl+Y, Delete) with CEP
if (window.csInterface && typeof csInterface.registerKeyEventsInterest === 'function') {
  try {
    var keyEvents = [
      { keyCode: 90, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, // Ctrl+Z
      { keyCode: 90, ctrlKey: true, metaKey: false, altKey: false, shiftKey: true },  // Ctrl+Shift+Z
      { keyCode: 89, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, // Ctrl+Y
      { keyCode: 90, ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }, // Cmd+Z (Mac)
      { keyCode: 90, ctrlKey: false, metaKey: true, altKey: false, shiftKey: true },  // Cmd+Shift+Z (Mac)
      { keyCode: 89, ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }, // Cmd+Y (Mac)
      { keyCode: 46, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },// Delete
      { keyCode: 8, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }  // Backspace
    ];
    csInterface.registerKeyEventsInterest(JSON.stringify(keyEvents));
  } catch (eKey) {}
}

// Global Keyboard Shortcuts for Undo/Redo
window.addEventListener('keydown', function (ev) {
  var target = ev.target;
  var isEditable = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
  if (isEditable && target.id !== 'transcript-view') {
    return;
  }

  var isMac = typeof navigator !== 'undefined' && navigator.platform && navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  var modifier = isMac ? ev.metaKey : ev.ctrlKey;

  if (modifier) {
    var key = ev.key ? ev.key.toLowerCase() : '';
    if (key === 'z') {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.shiftKey) {
        performRedo();
      } else {
        performUndo();
      }
    } else if (key === 'y') {
      ev.preventDefault();
      ev.stopPropagation();
      performRedo();
    }
  }
}, true);

// Event Listeners for Milestone 2 (Filler Detection & Linked Track Selection)
var btnFindFillers = document.getElementById('btn-find-fillers') || document.getElementById('btn-detect-fillers');
if (btnFindFillers) {
  btnFindFillers.addEventListener('click', function () {
    if (!State.doc) {
      log('Transcreva ou carregue uma sequência primeiro');
      return;
    }
    var detected = runFillerDetection();
    refreshTranscriptView();
    log('Detecção de vícios: ' + detected.length + ' palavra(s) encontrada(s)');
  });
}

var btnRemoveFillersBatch = document.getElementById('btn-remove-fillers-batch');
if (btnRemoveFillersBatch) {
  btnRemoveFillersBatch.addEventListener('click', function () {
    if (!State.detectedFillers || !State.detectedFillers.length) {
      log('Nenhum vício de linguagem detectado');
      return;
    }
    var targets = State.detectedFillers;
    var selectedIds = State.selectedIds || [];
    if (selectedIds.length > 0) {
      var selectedSet = new Set(selectedIds);
      var filtered = targets.filter(function (item) {
        return selectedSet.has(item.word.id);
      });
      if (filtered.length > 0) {
        targets = filtered;
      }
    }
    var count = targets.length;
    var confirmMsg = 'Remover ' + count + ' vício(s) de linguagem com ripple delete batch?\n\n' +
      'A sequência no Premiere será cortada do fim para o início para preservar a sincronia.';
    if (!window.confirm(confirmMsg)) return;

    var Detector = (typeof FillerDetector !== 'undefined') ? FillerDetector : window.FillerDetector;
    var ranges = Detector.getBatchRippleDeleteRanges(targets, getWordPaddingMs());
    ranges.forEach(function (rg) {
      rg.label = 'vício (' + (rg.wordIds ? rg.wordIds.length : 1) + ')';
      rg.paddingMs = getWordPaddingMs();
      rg.kind = 'words';
    });

    rippleDeleteRanges(ranges, 'Batch Vícios (' + count + ')').then(function (acc) {
      if (acc && acc.ok > 0) {
        log('Batch delete de vícios concluído: ' + acc.ok + ' cortes realizados');
      }
      refreshTranscriptView();
    });
  });
}

var toggleLinkedEl = document.getElementById('toggle-linked-selection');
if (toggleLinkedEl) {
  toggleLinkedEl.addEventListener('change', function () {
    if (State.trackSelectionManager) {
      var ModesObj = (typeof MODES !== 'undefined') ? MODES : (window.MODES || (State.trackSelectionManager.constructor.MODES));
      var linkedVal = (ModesObj && ModesObj.LINKED_AUDIO_VIDEO) ? ModesObj.LINKED_AUDIO_VIDEO : 'LINKED_AUDIO_VIDEO';
      var audioOnlyVal = (ModesObj && ModesObj.AUDIO_ONLY) ? ModesObj.AUDIO_ONLY : 'AUDIO_ONLY';
      var newMode = toggleLinkedEl.checked ? linkedVal : audioOnlyVal;
      State.trackSelectionManager.setMode(newMode);
      saveCaptionOpts();
      log('Modo de trilhas alterado: ' + State.trackSelectionManager.mode);
    }
  });
}

// Event Listener for Milestone 4 (Incremental Transcription Engine)
var btnIncrementalEl = document.getElementById('btn-transcribe-incremental');
if (btnIncrementalEl) {
  btnIncrementalEl.addEventListener('click', function () {
    if (State.isTranscribing || !State.jsxReady) return;
    State.isTranscribing = true;

    var btnMain = document.getElementById('btn-transcrever');
    if (btnMain) btnMain.disabled = true;
    btnIncrementalEl.disabled = true;
    btnIncrementalEl.textContent = 'Verificando timeline…';

    var model = document.getElementById('model-select').value;
    var language = document.getElementById('language-select').value;
    var opts = getCaptionOpts();
    saveCaptionOpts();

    evalExt(buildEvalCall('getTimelineClipsExt', []), 15000)
      .then(function (res) {
        if (!res || !res.success) {
          throw new Error((res && res.error) || 'Falha ao obter clips da timeline');
        }

        var snapshotClips = res.clips || [];
        var seqDuration = res.duration || 0;

        var currentWords = State.words;
        var mergeMgr = State.incrementalMergeManager || (typeof IncrementalMerge !== 'undefined' ? IncrementalMerge : null);

        var gaps = [];
        if (mergeMgr && typeof mergeMgr.findUntranscribedGaps === 'function') {
          gaps = mergeMgr.findUntranscribedGaps(res, currentWords, { minGapSec: 0.5 });
        } else if (mergeMgr && typeof mergeMgr.detectTimelineGaps === 'function') {
          gaps = mergeMgr.detectTimelineGaps(seqDuration, currentWords, { minGapSec: 0.5 });
        } else if (typeof IncrementalMerge !== 'undefined' && IncrementalMerge.detectTimelineGaps) {
          gaps = IncrementalMerge.detectTimelineGaps(seqDuration, currentWords, { minGapSec: 0.5 });
        }

        if (!gaps || gaps.length === 0) {
          var noGapsMsg = 'Nenhum trecho novo detectado na timeline';
          log(noGapsMsg);
          var metaEl = document.getElementById('tx-meta');
          if (metaEl) {
            metaEl.textContent = (metaEl.textContent || '') + ' · ' + noGapsMsg;
          }
          btnIncrementalEl.textContent = 'Transcrever Apenas Trechos Novos';
          btnIncrementalEl.disabled = false;
          if (btnMain) btnMain.disabled = false;
          State.isTranscribing = false;
          return;
        }

        log('Transcrevendo ' + gaps.length + ' trecho(s) novo(s) incremental(is)…');
        btnIncrementalEl.textContent = 'Transcrevendo trechos novos…';

        resetSteps();
        showProgress();
        setProgress(5, 'Obtendo áudio dos trechos novos…');
        setStep('step-export', 'active');

        return evalExt(buildEvalCall('exportarMixSequenceExt', []), 300000)
          .then(function (audioRes) {
            if (!audioRes || !audioRes.success || !audioRes.audioPath) {
              throw new Error((audioRes && audioRes.error) || 'Falha ao obter áudio da sequência');
            }
            setStep('step-export', 'done');
            setStep('step-transcribe', 'active');
            setProgress(25, 'Transcrevendo trechos com Whisper…');

            return runPython(audioRes.audioPath, model, language, opts)
              .then(function (pyRes) {
                setStep('step-transcribe', 'done');
                setStep('step-srt', 'done');
                setProgress(80, 'Mesclando novos trechos…');

                var gapWordsData = readWordsJsonFile(pyRes.wordsJson);
                var rawNewWords = (gapWordsData && gapWordsData.words) || [];

                var newGapWords = [];
                var gapIdx, wordIdx;
                for (wordIdx = 0; wordIdx < rawNewWords.length; wordIdx++) {
                  var w = rawNewWords[wordIdx];
                  var wStart = Number(w.start) || 0;
                  var wEnd = Number(w.end) || 0;
                  var isInGap = false;
                  for (gapIdx = 0; gapIdx < gaps.length; gapIdx++) {
                    var g = gaps[gapIdx];
                    if (wStart >= g.start - 0.1 && wEnd <= g.end + 0.1) {
                      isInGap = true;
                      break;
                    }
                  }
                  if (isInGap) {
                    var nStr = String(newGapWords.length + 1);
                    while (nStr.length < 4) nStr = '0' + nStr;
                    newGapWords.push({
                      id: w.id || ('w_inc_' + Date.now() + '_' + nStr),
                      text: String(w.text || w.word || ''),
                      start: wStart,
                      end: wEnd,
                      conf: w.conf != null ? Number(w.conf) : null
                    });
                  }
                }

                if (!State.doc) {
                  State.doc = TranscriptCore.emptyDoc();
                  State.doc.sequenceName = State.sequenceName;
                  State.doc.model = model;
                  State.doc.language = language;
                }

                if (State.undoRedoManager) {
                  State.undoRedoManager.pushState(State.doc);
                }

                var mergedWords = [];
                if (mergeMgr && typeof mergeMgr.mergeIncrementalWords === 'function') {
                  mergedWords = mergeMgr.mergeIncrementalWords(State.doc.words || [], newGapWords);
                } else if (mergeMgr && typeof mergeMgr.mergeNewSegments === 'function') {
                  mergedWords = mergeMgr.mergeNewSegments(State.doc.words || [], newGapWords);
                } else if (typeof IncrementalMerge !== 'undefined' && IncrementalMerge.mergeNewSegments) {
                  mergedWords = IncrementalMerge.mergeNewSegments(State.doc.words || [], newGapWords);
                } else {
                  mergedWords = (State.doc.words || []).concat(newGapWords);
                  mergedWords.sort(function (a, b) { return a.start - b.start; });
                }

                State.doc.words = mergedWords;
                refreshTranscriptView();
                return saveDocToProject();
              });
          })
          .then(function () {
            setProgress(100, 'Transcrição incremental concluída!');
            log('Transcrição incremental concluída com sucesso');
            btnIncrementalEl.textContent = 'Transcrever Apenas Trechos Novos';
            btnIncrementalEl.disabled = false;
            if (btnMain) btnMain.disabled = false;
            State.isTranscribing = false;
            setTimeout(hideProgress, 2500);
          });
      })
      .catch(function (err) {
        var errMsg = (err && err.message) ? err.message : String(err);
        log('ERRO Transcrição Incremental: ' + errMsg);
        setProgress(0, 'Erro');
        btnIncrementalEl.textContent = 'Transcrever Apenas Trechos Novos';
        btnIncrementalEl.disabled = false;
        if (btnMain) btnMain.disabled = false;
        State.isTranscribing = false;
      });
  });
}

loadJsx().then(function () {
  checkSequence();
  setInterval(checkSequence, 5000);
  setInterval(pollTimeline, 350);
}).catch(function (e) {
  log('ERRO JSX: ' + e.message);
});

// ============================================================
// Dropdown Menu & Modal System (Premiere-style UI v2.1.0)
// ============================================================

(function initMenuAndModals() {
  // --- Dropdown Menu ---
  var menuTrigger = document.getElementById('btn-menu-trigger');
  var dropdown = document.getElementById('dropdown-menu');
  var backdrop = document.getElementById('dropdown-backdrop');

  function toggleMenu() {
    if (!dropdown || !backdrop) return;
    var visible = dropdown.style.display !== 'none';
    dropdown.style.display = visible ? 'none' : 'block';
    backdrop.style.display = visible ? 'none' : 'block';
  }

  function closeMenu() {
    if (dropdown) dropdown.style.display = 'none';
    if (backdrop) backdrop.style.display = 'none';
  }

  if (menuTrigger) menuTrigger.addEventListener('click', function (e) {
    e.stopPropagation();
    toggleMenu();
  });
  if (backdrop) backdrop.addEventListener('click', closeMenu);

  // Close menu when clicking a non-checkbox menu item
  if (dropdown) {
    dropdown.addEventListener('click', function (e) {
      var item = e.target.closest('.pp-dd-item');
      if (item && !item.classList.contains('pp-dd-check') && !item.disabled) {
        closeMenu();
      }
    });
  }

  // --- Modals ---
  function openModal(id) {
    var modal = document.getElementById(id);
    if (modal) modal.style.display = 'flex';
  }

  function closeModalById(id) {
    var modal = document.getElementById(id);
    if (modal) modal.style.display = 'none';
  }

  // Open modal buttons
  var btnSettings = document.getElementById('btn-open-settings');
  var btnSilences = document.getElementById('btn-open-silences');
  var btnLog = document.getElementById('btn-open-log');

  if (btnSettings) btnSettings.addEventListener('click', function () { openModal('settings-modal'); });
  if (btnSilences) btnSilences.addEventListener('click', function () { openModal('silences-modal'); });
  if (btnLog) btnLog.addEventListener('click', function () { openModal('log-modal'); });

  // Close modal buttons (both X and "Fechar")
  document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      closeModalById(btn.getAttribute('data-close-modal'));
    });
  });

  // Close modal when clicking overlay background
  document.querySelectorAll('.pp-modal-overlay').forEach(function (overlay) {
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) {
        overlay.style.display = 'none';
      }
    });
  });

  // Escape key closes modals and dropdown
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      // Close dropdown first
      if (dropdown && dropdown.style.display !== 'none') {
        closeMenu();
        return;
      }
      // Then close topmost modal
      var modals = document.querySelectorAll('.pp-modal-overlay');
      for (var i = modals.length - 1; i >= 0; i--) {
        if (modals[i].style.display !== 'none') {
          modals[i].style.display = 'none';
          return;
        }
      }
    }
  });
})();
