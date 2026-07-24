'use strict';

var csInterface;
try { csInterface = new CSInterface(); } catch (e) { csInterface = null; }

var State = {
  sequenceName: '',
  isTranscribing: false,
  logLines: []
};

// ============================================================
// UTILS
// ============================================================

function evalExt(script, timeoutMs) {
  timeoutMs = timeoutMs || 300000;
  return new Promise(function (resolve, reject) {
    if (!csInterface) { resolve(null); return; }
    var done = false;
    var timer = setTimeout(function () {
      if (!done) { done = true; reject(new Error('Timeout (' + timeoutMs + 'ms)'));
      }
    }, timeoutMs);
    csInterface.evalScript(script, function (result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (result === null || result === undefined || result === 'undefined') { resolve(null); return; }
      if (result === 'EvalScript error.' || result === 'EvalScript error') {
        reject(new Error('EvalScript error — script=' + String(script).substring(0, 120)));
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
  for (var i = 0; i < args.length; i++) {
    parts.push(JSON.stringify(String(args[i])));
  }
  return fnName + '(' + parts.join(', ') + ')';
}

function log(msg) {
  State.logLines.push('[' + new Date().toLocaleTimeString() + '] ' + msg);
  console.log('[Whisper] ' + msg);
  var el = document.getElementById('log');
  if (el) el.textContent = State.logLines.join('\n');
}

// ============================================================
// PROGRESS UI
// ============================================================

function showProgress() {
  document.getElementById('progress-section').style.display = 'block';
}

function setProgress(percent, text) {
  var bar = document.getElementById('progress-bar');
  var txt = document.getElementById('progress-text');
  if (bar) bar.style.width = percent + '%';
  if (txt) txt.textContent = text;
}

function setStep(stepId, status) {
  var el = document.getElementById(stepId);
  if (!el) return;
  el.className = 'step ' + status;
}

function resetSteps() {
  ['step-export', 'step-transcribe', 'step-srt', 'step-import'].forEach(function (id) {
    setStep(id, 'pending');
  });
}

// ============================================================
// SEQUENCE INFO
// ============================================================

function checkSequence() {
  evalExt(buildEvalCall('verificarSequenciaExt', []), 10000)
    .then(function (r) {
      var el = document.getElementById('seq-info');
      if (r && r.name) {
        State.sequenceName = r.name;
        el.innerHTML = '<span style="color:#4caf50">' + r.name + '</span>' +
          (r.frameSize ? ' <span style="color:#888;font-size:11px">(' + r.frameSize + ')</span>' : '');
        document.getElementById('btn-transcrever').disabled = false;
        log('Sequencia ativa: ' + r.name);
      } else {
        el.innerHTML = '<span class="error">Nenhuma sequencia ativa. Abra uma sequencia no Premiere.</span>';
        document.getElementById('btn-transcrever').disabled = true;
      }
    })
    .catch(function (e) {
      document.getElementById('seq-info').innerHTML = '<span class="error">Erro: ' + e.message + '</span>';
    });
}

// ============================================================
// VERIFICAR DEPENDENCIAS
// ============================================================

document.getElementById('btn-verificar').addEventListener('click', function () {
  log('=== Verificando dependencias ===');

  evalExt(buildEvalCall('verificarDependenciasExt', []), 30000)
    .then(function (r) {
      if (!r) { log('ERRO: Sem resposta do ExtendScript.'); return; }

      log('Python: ' + (r.pythonFound ? 'OK (' + r.pythonPath + ')' : 'NAO ENCONTRADO'));
      if (r.pythonVersion) log('  Versao: ' + r.pythonVersion);

      log('Script transcricao: ' + (r.scriptFound ? 'OK (' + r.scriptPath + ')' : 'NAO ENCONTRADO'));

      if (r.models && r.models.length > 0) {
        log('Modelos no cache: ' + r.models.join(', '));
      } else {
        log('Modelos no cache: nenhum (baixe pelo menos um modelo com faster-whisper)');
      }

      if (r.ready) {
        log('Tudo pronto para transcrever!');
        document.getElementById('btn-transcrever').disabled = false;
      } else {
        var msgs = [];
        if (!r.pythonFound) msgs.push('Python nao encontrado');
        if (!r.scriptFound) msgs.push('Script de transcricao nao encontrado');
        log('AVISO: ' + msgs.join('; '));
      }
    })
    .catch(function (e) {
      log('ERRO: ' + e.message);
    });
});

// ============================================================
// TRANSCREVER
// ============================================================

document.getElementById('btn-transcrever').addEventListener('click', function () {
  if (State.isTranscribing) return;
  State.isTranscribing = true;

  var btn = document.getElementById('btn-transcrever');
  btn.disabled = true;
  btn.textContent = 'Transcrevendo...';

  var model = document.getElementById('model-select').value;
  var language = document.getElementById('language-select').value;

  resetSteps();
  showProgress();
  setProgress(5, 'Iniciando...');
  setStep('step-export', 'active');
  log('=== Iniciando transcricao ===');
  log('Modelo: ' + model + ' | Idioma: ' + language);

  // Step 1: Export audio
  evalExt(buildEvalCall('exportarAudioExt', [model, language]), 300000)
    .then(function (r) {
      setStep('step-export', 'done');
      setProgress(25, 'Audio exportado');

      if (!r || !r.success) {
        throw new Error((r && r.error) || 'Falha ao exportar audio');
      }

      log('Audio exportado: ' + (r.audioPath || '?') + ' (' + (r.method || '?') + ')');
      setStep('step-transcribe', 'active');
      setProgress(30, 'Transcrevendo com Whisper...');
      log('Chamando Python para transcricao...');

      // Step 2: Transcribe - this is synchronous in ExtendScript (callSystem blocks)
      // The ExtendScript handles the whole flow internally
      setStep('step-transcribe', 'done');
      setStep('step-srt', 'done');
      setProgress(80, 'SRT gerado');

      // Step 3: Import captions
      setStep('step-import', 'active');
      log('Importando SRT como caption track...');
      return evalExt(buildEvalCall('importarSrtTranscritoExt', []), 60000);
    })
    .then(function (r) {
      setStep('step-import', 'done');
      setProgress(100, 'Concluido!');

      var msg = 'Legendas importadas com sucesso!';
      if (r && r.modo) msg += ' (' + r.modo + ')';
      if (r && r.cuesOnDisk) msg += ' — ' + r.cuesOnDisk + ' legendas';
      log(msg);
      log('=== Transcricao concluida ===');

      btn.disabled = false;
      btn.textContent = 'Transcrever';
      State.isTranscribing = false;
    })
    .catch(function (e) {
      setProgress(0, 'Erro');
      // Marca ultimo step ativo como erro
      var steps = ['step-export', 'step-transcribe', 'step-srt', 'step-import'];
      for (var i = 0; i < steps.length; i++) {
        var el = document.getElementById(steps[i]);
        if (el && el.classList.contains('active')) {
          el.className = 'step error';
          break;
        }
      }
      log('ERRO: ' + e.message);
      console.error(e);

      btn.disabled = false;
      btn.textContent = 'Transcrever';
      State.isTranscribing = false;
    });
});

// ============================================================
// INIT
// ============================================================

log('Whisper Captions carregado. CEP: ' + (window.__adobe_cep__ ? 'sim' : 'nao'));
checkSequence();

// Refresh sequence info periodically
setInterval(checkSequence, 5000);
