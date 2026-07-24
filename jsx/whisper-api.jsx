// ExtendScript para Premiere Pro - Whisper Captions
// ECMASCRIPT 3 COMPATIVEL

// ============================================================
// CONFIGURACAO
// ============================================================

var CONFIG = {
    pythonExe: 'C:/Users/PC TRABALHO/AppData/Local/Python/pythoncore-3.14-64/python.exe',
    scriptPath: 'C:/AutoCaptions/whisper_transcribe.py',
    tempDir: '',
    cacheDir: 'C:/Users/PC TRABALHO/.cache/huggingface/hub',
    // Preset WAV oficial do Premiere Pro 2026 (ideal p/ Whisper)
    wavPreset: 'C:/Program Files/Adobe/Adobe Premiere Pro 2026/Settings/EncoderPresets/WAV_Mono_16bit_16kHz.epr',
    wavPresetAlt: 'C:/Program Files/Adobe/Adobe Premiere Pro 2026/Settings/EncoderPresets/Wave48mono16.epr'
};

try {
    if (Folder.temp && Folder.temp.fsName) {
        CONFIG.tempDir = String(Folder.temp.fsName);
    }
} catch (eTemp) {}
if (!CONFIG.tempDir) {
    CONFIG.tempDir = 'C:/Windows/Temp';
}

var g_ultimoSrtPath = '';
var g_ultimoAudioPath = '';

// ============================================================
// UTILITARIOS
// ============================================================

function logExt(msg) {
    try { $.writeln('[Whisper] ' + msg); } catch (e) {}
}

function strTrim(s) {
    return String(s || '').replace(/^\s+/, '').replace(/\s+$/, '');
}

function jsonOk(obj) {
    return JSON.stringify(obj);
}

function jsonErr(msg) {
    return JSON.stringify({ error: String(msg || 'Erro desconhecido') });
}

function toWinPath(p) {
    return String(p || '').replace(/\//g, '\\');
}

function fileExists(p) {
    try {
        var f = new File(toWinPath(p));
        return f.exists && f.length > 0;
    } catch (e) {
        return false;
    }
}

// ============================================================
// VERIFICAR SEQUENCIA ATIVA
// ============================================================

function verificarSequenciaExt() {
    try {
        var proj = app.project;
        if (!proj) return jsonErr('Nenhum projeto aberto no Premiere');

        var seq = proj.activeSequence;
        if (!seq) return jsonOk({ name: null });

        var frameInfo = '';
        try {
            frameInfo = seq.frameSizeHorizontal + 'x' + seq.frameSizeVertical;
        } catch (eF) {}

        var videoTracks = 0;
        var audioTracks = 0;
        try { videoTracks = seq.videoTracks.numTracks; } catch (eVt) {}
        try { audioTracks = seq.audioTracks.numTracks; } catch (eAt) {}

        var projPath = '';
        try { projPath = proj.path || ''; } catch (eP) { projPath = ''; }
        var projName = proj.name || '';
        if (!projName && projPath) {
            var fProj = new File(toWinPath(projPath));
            projName = fProj.name;
        }

        return jsonOk({
            name: seq.name,
            projectName: projName,
            projectPath: projPath,
            frameSize: frameInfo,
            videoTracks: videoTracks,
            audioTracks: audioTracks
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ============================================================
// VERIFICAR DEPENDENCIAS
// ============================================================

function encontrarPythonPath() {
    if (CONFIG.pythonExe && fileExists(CONFIG.pythonExe)) return toWinPath(CONFIG.pythonExe);
    try {
        var out = system.callSystem('cmd.exe /c "where python"');
        if (out) {
            var lines = String(out).split(/[\r\n]+/);
            for (var i = 0; i < lines.length; i++) {
                var p = strTrim(lines[i]);
                if (p && fileExists(p) && p.toLowerCase().indexOf('windowsapps') === -1) {
                    CONFIG.pythonExe = p;
                    return toWinPath(p);
                }
            }
        }
    } catch (eW) {}
    var envLocal = $.getenv('LOCALAPPDATA') || 'C:\\Users\\PC TRABALHO\\AppData\\Local';
    var cand = [
        envLocal + '\\Python\\pythoncore-3.14-64\\python.exe',
        envLocal + '\\Programs\\Python\\Python311\\python.exe',
        envLocal + '\\Programs\\Python\\Python312\\python.exe',
        envLocal + '\\Programs\\Python\\Python310\\python.exe',
        'C:\\Python311\\python.exe',
        'C:\\Python310\\python.exe'
    ];
    for (var j = 0; j < cand.length; j++) {
        if (fileExists(cand[j])) {
            CONFIG.pythonExe = cand[j];
            return toWinPath(cand[j]);
        }
    }
    return '';
}

function encontrarScriptPath() {
    if (CONFIG.scriptPath && fileExists(CONFIG.scriptPath)) return toWinPath(CONFIG.scriptPath);
    try {
        var folderJSX = new File($.fileName).parent;
        var rootFolder = folderJSX.parent;
        var candExt = toWinPath(rootFolder.fsName + '\\assets\\whisper_transcribe.py');
        if (fileExists(candExt)) {
            CONFIG.scriptPath = candExt;
            return candExt;
        }
    } catch (eE) {}
    var legacy = 'C:\\AutoCaptions\\whisper_transcribe.py';
    if (fileExists(legacy)) {
        CONFIG.scriptPath = legacy;
        return legacy;
    }
    return '';
}

function verificarDependenciasExt() {
    try {
        var pythonExe = encontrarPythonPath();
        var pythonFound = (pythonExe !== '' && fileExists(pythonExe));

        var pythonVersion = '';
        if (pythonFound) {
            try {
                var cmd = 'cmd.exe /c ""' + pythonExe + '" --version"';
                pythonVersion = strTrim(String(system.callSystem(cmd) || '').replace(/[\r\n]+/g, ' '));
            } catch (eVer) {}
        }

        var scriptPath = encontrarScriptPath();
        var scriptFound = (scriptPath !== '' && fileExists(scriptPath));

        var models = [];
        try {
            var cacheDir = new Folder(toWinPath(CONFIG.cacheDir));
            if (cacheDir.exists) {
                var entries = cacheDir.getFiles();
                var i;
                for (i = 0; i < entries.length; i++) {
                    var name = String(entries[i].name || '');
                    if (name.indexOf('whisper') >= 0 || name.indexOf('faster-whisper') >= 0) {
                        models.push(name.replace(/^models--/, '').replace(/--/g, '/'));
                    }
                }
            }
        } catch (eCache) {}

        var presetOk = fileExists(CONFIG.wavPreset) || fileExists(CONFIG.wavPresetAlt);

        return jsonOk({
            pythonFound: pythonFound,
            pythonPath: pythonExe,
            pythonVersion: pythonVersion,
            scriptFound: scriptFound,
            scriptPath: scriptPath,
            models: models,
            presetOk: presetOk,
            ready: pythonFound && scriptFound
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ============================================================
// OBTER AUDIO DA SEQUENCE (sem export longo)
// ============================================================
// Prioridade:
//  1) Arquivo de midia dos clips de audio (path original)
//  2) Arquivo de midia dos clips de video (Whisper le video)
//  3) Export WAV com preset oficial Adobe (so se necessario)

function obterAudioPathExt() {
    try {
        var proj = app.project;
        if (!proj) return jsonErr('Nenhum projeto aberto');

        var seq = proj.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        // 1) Clips de audio
        var audioMedia = collectMediaFromTracks(seq.audioTracks, true);
        if (audioMedia.length === 1 && fileExists(audioMedia[0].path)) {
            g_ultimoAudioPath = audioMedia[0].path;
            logExt('Audio direto: ' + g_ultimoAudioPath);
            return jsonOk({
                success: true,
                audioPath: g_ultimoAudioPath,
                method: 'source_audio_clip',
                clips: audioMedia.length
            });
        }

        // 2) Clips de video (audio embutido)
        var videoMedia = collectMediaFromTracks(seq.videoTracks, false);
        if (videoMedia.length === 1 && fileExists(videoMedia[0].path)) {
            g_ultimoAudioPath = videoMedia[0].path;
            logExt('Video fonte (audio embutido): ' + g_ultimoAudioPath);
            return jsonOk({
                success: true,
                audioPath: g_ultimoAudioPath,
                method: 'source_video_clip',
                clips: videoMedia.length
            });
        }

        // 3) Varios clips: tenta o maior arquivo (geralmente a narracao principal)
        var all = audioMedia.concat(videoMedia);
        if (all.length > 0) {
            var best = pickLargestMedia(all);
            if (best && fileExists(best.path)) {
                g_ultimoAudioPath = best.path;
                logExt('Maior midia da timeline: ' + g_ultimoAudioPath + ' (' + all.length + ' clips)');
                return jsonOk({
                    success: true,
                    audioPath: g_ultimoAudioPath,
                    method: 'largest_source_clip',
                    clips: all.length,
                    warning: all.length > 1
                        ? 'Varios clips na timeline; usando o maior arquivo. Se precisar do mix completo, exporte WAV manualmente.'
                        : ''
                });
            }
        }

        // 4) Export WAV com preset Adobe real (rapido, mono 16kHz)
        logExt('Nenhuma midia fonte unica — exportando WAV...');
        var exported = exportSequenceAsWav(seq);
        if (exported.success) {
            g_ultimoAudioPath = exported.audioPath;
            return jsonOk({
                success: true,
                audioPath: exported.audioPath,
                method: exported.method,
                clips: all.length
            });
        }

        return jsonErr(
            'Nao foi possivel obter audio. ' +
            'Coloque um arquivo de audio/video na timeline, ou exporte WAV manualmente. ' +
            (exported.error || '')
        );
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

function collectMediaFromTracks(tracks, isAudio) {
    var result = [];
    var seen = {};
    if (!tracks) return result;

    try {
        var t, c;
        for (t = 0; t < tracks.numTracks; t++) {
            var track = tracks[t];
            if (!track || !track.clips) continue;
            for (c = 0; c < track.clips.numItems; c++) {
                try {
                    var clip = track.clips[c];
                    if (!clip || !clip.projectItem) continue;
                    var mediaPath = '';
                    try {
                        mediaPath = clip.projectItem.getMediaPath();
                    } catch (eM) {
                        mediaPath = '';
                    }
                    if (!mediaPath) continue;
                    mediaPath = toWinPath(mediaPath);
                    var key = mediaPath.toLowerCase();
                    if (seen[key]) continue;
                    seen[key] = true;

                    var size = 0;
                    try {
                        var f = new File(mediaPath);
                        if (f.exists) size = f.length;
                    } catch (eS) {}

                    result.push({
                        path: mediaPath,
                        size: size,
                        name: clip.name || '',
                        start: clip.start ? clip.start.seconds : 0
                    });
                } catch (eClip) {}
            }
        }
    } catch (e) {}

    return result;
}

function pickLargestMedia(list) {
    if (!list || !list.length) return null;
    var best = list[0];
    var i;
    for (i = 1; i < list.length; i++) {
        if ((list[i].size || 0) > (best.size || 0)) best = list[i];
    }
    return best;
}

function resolveWavPreset() {
    if (fileExists(CONFIG.wavPreset)) return toWinPath(CONFIG.wavPreset);
    if (fileExists(CONFIG.wavPresetAlt)) return toWinPath(CONFIG.wavPresetAlt);

    // Busca generica em Premiere Pro *
    try {
        var adobe = new Folder('C:/Program Files/Adobe');
        if (adobe.exists) {
            var folders = adobe.getFiles('Adobe Premiere Pro*');
            var i, j;
            for (i = 0; i < folders.length; i++) {
                if (!(folders[i] instanceof Folder)) continue;
                var presets = [
                    folders[i].fsName + '\\Settings\\EncoderPresets\\WAV_Mono_16bit_16kHz.epr',
                    folders[i].fsName + '\\Settings\\EncoderPresets\\Wave48mono16.epr',
                    folders[i].fsName + '\\MediaIO\\systempresets\\3F3F3F3F_57415645\\Waveform Audio 48kHz 16-bit.epr'
                ];
                for (j = 0; j < presets.length; j++) {
                    if (fileExists(presets[j])) return toWinPath(presets[j]);
                }
            }
        }
    } catch (e) {}

    return '';
}

function exportSequenceAsWav(seq) {
    var outDir = toWinPath(CONFIG.tempDir || 'C:\\Windows\\Temp');
    var ts = String(new Date().getTime());
    var wavPath = outDir + '\\premiere_whisper_' + ts + '.wav';
    var preset = resolveWavPreset();

    if (!preset) {
        return { success: false, error: 'Preset WAV do Premiere nao encontrado.' };
    }

    var inSec = 'none';
    try { var inp = seq.getInPoint(); if (inp) inSec = inp.seconds.toFixed(3) + 's'; } catch (eI) {}
    var outSec = 'none';
    try { var outp = seq.getOutPoint(); if (outp) outSec = outp.seconds.toFixed(3) + 's'; } catch (eO) {}
    var zpSec = '0s';
    try { if (seq.zeroPoint) zpSec = seq.zeroPoint.seconds.toFixed(3) + 's'; } catch (eZ) {}

    logExt('Export WAV preset=' + preset);
    logExt('Export out=' + wavPath);
    logExt('Export WAV sequence state: zeroPoint=' + zpSec + ' InPoint=' + inSec + ' OutPoint=' + outSec);

    try {
        // workAreaType: 1 = ENCODER_ENTIRE (força exportar toda a sequência a partir de 00:00:00:00)
        seq.exportAsMediaDirect(wavPath, preset, 1);
    } catch (eExp) {
        return { success: false, error: 'exportAsMediaDirect: ' + (eExp.message || eExp) };
    }

    // Aguarda ate 90s (export real)
    var f = new File(wavPath);
    var waited = 0;
    while (waited < 90) {
        $.sleep(500);
        waited++;
        if (f.exists && f.length > 1024) {
            logExt('WAV exportado em ~' + (waited * 0.5) + 's size=' + f.length);
            return {
                success: true,
                audioPath: f.fsName,
                method: 'exportAsMediaDirect_wav_adobe'
            };
        }
    }

    return {
        success: false,
        error: 'Timeout aguardando WAV (' + wavPath + '). Preset: ' + preset
    };
}

// ============================================================
// TRANSCRICAO PYTHON (passo separado — nao trava na exportacao)
// ============================================================

function transcreverAudioExt(audioPath, model, language) {
    try {
        audioPath = toWinPath(audioPath || g_ultimoAudioPath);
        if (!audioPath || !fileExists(audioPath)) {
            return jsonErr('Arquivo de audio nao encontrado: ' + audioPath);
        }

        g_ultimoAudioPath = audioPath;
        var outDir = toWinPath(CONFIG.tempDir || 'C:\\Windows\\Temp');

        logExt('Python transcribe: ' + audioPath);
        logExt('model=' + model + ' lang=' + language);

        var result = executarPythonTranscricao(audioPath, model, language, outDir);
        if (!result.success) {
            return jsonErr(result.error || 'Falha na transcricao');
        }

        g_ultimoSrtPath = result.srtPath;
        return jsonOk({
            success: true,
            audioPath: audioPath,
            srtPath: result.srtPath,
            cues: result.cues || 0,
            pythonOutput: result.output || ''
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// Compat: fluxo antigo em uma chamada
function exportarAudioExt(model, language) {
    try {
        var got = obterAudioPathExt();
        var parsed;
        try { parsed = JSON.parse(got); } catch (eP) { return got; }
        if (parsed.error) return got;
        if (!parsed.success || !parsed.audioPath) {
            return jsonErr(parsed.error || 'Falha ao obter audio');
        }

        var tr = transcreverAudioExt(parsed.audioPath, model, language);
        var trObj;
        try { trObj = JSON.parse(tr); } catch (eT) { return tr; }
        if (trObj.error) return tr;

        trObj.method = parsed.method;
        if (parsed.warning) trObj.warning = parsed.warning;
        return JSON.stringify(trObj);
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ============================================================
// EXECUTAR PYTHON
// ============================================================

function executarPythonTranscricao(audioPath, model, language, outputDir) {
    try {
        var pythonExe = toWinPath(CONFIG.pythonExe);
        var scriptPath = toWinPath(CONFIG.scriptPath);

        if (!fileExists(pythonExe)) {
            return { success: false, error: 'Python nao encontrado: ' + pythonExe };
        }
        if (!fileExists(scriptPath)) {
            return { success: false, error: 'Script nao encontrado: ' + scriptPath };
        }

        var outDirNorm = toWinPath(outputDir || CONFIG.tempDir);
        // Log em arquivo para debug (callSystem as vezes engole stderr)
        var logPath = outDirNorm + '\\whisper_run.log';

        // start /wait garante que o processo termine antes de retornar
        var cmd =
            'cmd.exe /c ""' + pythonExe + '" -u "' + scriptPath + '" "' + toWinPath(audioPath) +
            '" --model ' + model +
            ' --language ' + language +
            ' --output_dir "' + outDirNorm +
            '" > "' + logPath + '" 2>&1"';

        logExt('CMD: ' + cmd);

        var output = '';
        try {
            output = String(system.callSystem(cmd) || '');
        } catch (eCall) {
            return {
                success: false,
                error: 'Erro ao chamar Python: ' + (eCall.message || eCall),
                output: output
            };
        }

        // Le log do Python
        try {
            var logFile = new File(logPath);
            if (logFile.exists) {
                logFile.encoding = 'UTF-8';
                logFile.open('r');
                var logContent = logFile.read() || '';
                logFile.close();
                if (logContent) output = logContent + '\n' + output;
            }
        } catch (eLog) {}

        logExt('Python out len=' + output.length);

        var audioName = (new File(toWinPath(audioPath))).name;
        var baseName = audioName.replace(/\.[^.]+$/, '');
        var srtPath = outDirNorm.replace(/\\+$/, '') + '\\' + baseName + '.srt';

        var lines = String(output).split(/[\r\n]+/);
        var i;
        for (i = 0; i < lines.length; i++) {
            var line = lines[i];
            if (line.indexOf('SRT_PATH=') === 0) {
                srtPath = strTrim(line.substring(9));
                break;
            }
            if (line.toLowerCase().indexOf('.srt') >= 0) {
                var m = line.match(/([A-Za-z]:\\[^\r\n"]+\.srt)/);
                if (m) {
                    srtPath = strTrim(m[1]);
                    break;
                }
            }
        }

        var srtFile = new File(srtPath);
        if (!srtFile.exists) {
            var altPath = toWinPath(audioPath).replace(/\.[^.]+$/, '') + '.srt';
            srtFile = new File(altPath);
            if (srtFile.exists) {
                srtPath = altPath;
            } else {
                return {
                    success: false,
                    error: 'SRT nao gerado. Log: ' + String(output).substring(0, 800),
                    output: output
                };
            }
        }

        var cues = countSrtCuesExt(srtFile);
        g_ultimoSrtPath = srtFile.fsName;

        return {
            success: true,
            srtPath: srtFile.fsName,
            cues: cues,
            output: output
        };
    } catch (e) {
        return { success: false, error: e.message || String(e) };
    }
}

// ============================================================
// IMPORTAR SRT
// ============================================================

function importarSrtTranscritoExt() {
    try {
        if (!g_ultimoSrtPath) {
            return jsonErr('Nenhum SRT gerado. Execute a transcricao primeiro.');
        }
        return importarLegendasExt(g_ultimoSrtPath);
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

/**
 * Copia SRT para path limpo (sem espacos) perto do projeto.
 * Premiere falha com "erro generico" em paths com espaco / 8.3 / SRT malformado.
 */
function prepareSrtForImport(srtPath) {
    var src = new File(toWinPath(srtPath));
    if (!src.exists) return { error: 'SRT nao encontrado: ' + srtPath };

    // Destino preferencial: pasta do projeto
    var destDir = toWinPath(CONFIG.tempDir || 'C:\\Windows\\Temp');
    try {
        if (app.project && app.project.path) {
            var projFile = new File(app.project.path);
            if (projFile.parent && projFile.parent.exists) {
                destDir = projFile.parent.fsName;
            }
        }
    } catch (eDir) {}

    var destPath = destDir.replace(/\\+$/, '') + '\\whisper_captions_' + String(new Date().getTime()) + '.srt';
    var dest = new File(destPath);

    // Le conteudo e regrava UTF-8 limpo com CRLF
    src.encoding = 'UTF-8';
    if (!src.open('r')) return { error: 'Nao abriu SRT: ' + src.fsName };
    var raw = src.read() || '';
    src.close();

    // Normaliza quebras (corrige \\r\\r\\n de Python no Windows)
    raw = String(raw).replace(/\r\r\n/g, '\n').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var blocks = raw.split(/\n\n+/);
    var out = [];
    var i, bi;
    var cueN = 0;
    for (bi = 0; bi < blocks.length; bi++) {
        var block = strTrim(blocks[bi]);
        if (!block) continue;
        var lines = block.split('\n');
        // remove linhas vazias internas
        var clean = [];
        for (i = 0; i < lines.length; i++) {
            var ln = strTrim(lines[i]);
            if (ln) clean.push(ln);
        }
        if (clean.length < 2) continue;
        // encontra linha com -->
        var timeIdx = -1;
        for (i = 0; i < clean.length; i++) {
            if (clean[i].indexOf('-->') >= 0) { timeIdx = i; break; }
        }
        if (timeIdx < 0) continue;
        var textLines = clean.slice(timeIdx + 1);
        if (!textLines.length) continue;
        cueN++;
        out.push(String(cueN));
        out.push(clean[timeIdx]);
        out.push(textLines.join(' '));
        out.push('');
    }

    if (cueN === 0) return { error: 'SRT sem cues validos' };

    var body = out.join('\r\n');
    if (body.charAt(body.length - 1) !== '\n') body += '\r\n';

    dest.encoding = 'UTF-8';
    try { dest.lineFeed = 'Windows'; } catch (eLf) {}
    if (!dest.open('w')) return { error: 'Nao escreveu SRT: ' + destPath };
    // BOM UTF-8 ajuda o Premiere com acentos
    dest.write('\uFEFF');
    dest.write(body);
    dest.close();

    logExt('SRT preparado: ' + dest.fsName + ' cues=' + cueN);
    return { path: dest.fsName, cues: cueN };
}

function importarLegendasExt(srtPath) {
    try {
        var proj = app.project;
        if (!proj) return jsonErr('Nenhum projeto aberto');

        var seq = proj.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequence ativa');

        var prep = prepareSrtForImport(srtPath);
        if (prep.error) return jsonErr(prep.error);

        var f = new File(prep.path);
        if (!f.exists) return jsonErr('SRT preparado sumiu: ' + prep.path);

        var cuesOnDisk = prep.cues || countSrtCuesExt(f);
        logExt('Import SRT: ' + f.fsName + ' cues=' + cuesOnDisk);

        var targetBin = null;
        try {
            var root = proj.rootItem;
            var b;
            for (b = 0; b < root.children.numItems; b++) {
                if (root.children[b].type === ProjectItemType.BIN &&
                    root.children[b].name === 'Legendas') {
                    targetBin = root.children[b];
                    break;
                }
            }
            if (!targetBin) targetBin = root.createBin('Legendas');
        } catch (eBin) {
            targetBin = proj.rootItem;
        }

        var importOk = false;
        try {
            importOk = proj.importFiles([f.fsName], true, targetBin, false);
            if (importOk === false) importOk = false;
            else importOk = true;
        } catch (eImp) {
            return jsonErr('Falha ao importar SRT: ' + (eImp.message || String(eImp)));
        }

        if (!importOk) {
            return jsonErr('importFiles retornou false para: ' + f.fsName);
        }

        var srtItem = findProjectItemByPathExt(f.fsName);
        if (!srtItem) srtItem = findProjectItemByNameExt(f.name || f.displayName);
        if (!srtItem) {
            return jsonOk({
                success: false,
                imported: true,
                path: f.fsName,
                cuesOnDisk: cuesOnDisk,
                modo: 'manual',
                hint: 'SRT no bin Legendas. Arraste para o inicio da timeline.'
            });
        }

        var ok = false;
        var modo = '';
        try {
            if (typeof seq.createCaptionTrack === 'function') {
                var fmt = null;
                try {
                    if (typeof Sequence.CAPTION_FORMAT_SUBTITLE !== 'undefined') {
                        fmt = Sequence.CAPTION_FORMAT_SUBTITLE;
                    }
                } catch (eFmt) {}
                if (fmt !== null) ok = seq.createCaptionTrack(srtItem, 0, fmt);
                else ok = seq.createCaptionTrack(srtItem, 0);
                ok = (ok !== false);
                modo = 'createCaptionTrack';
            }
        } catch (eCap) {
            logExt('createCaptionTrack: ' + (eCap.message || eCap));
            ok = false;
        }

        if (!ok) {
            try {
                seq.overwriteClip(srtItem, 0, 0, 0);
                ok = true;
                modo = 'overwriteClip';
            } catch (eOw) {}
        }

        if (!ok) {
            try {
                ensureVideoTracksExt(seq, seq.videoTracks.numTracks + 1);
                var vIdx = seq.videoTracks.numTracks - 1;
                seq.overwriteClip(srtItem, 0, vIdx, 0);
                ok = true;
                modo = 'videoTrack_V' + (vIdx + 1);
            } catch (eFb) {
                return jsonOk({
                    success: false,
                    imported: true,
                    path: f.fsName,
                    cuesOnDisk: cuesOnDisk,
                    modo: 'manual',
                    hint: 'SRT no bin Legendas. Arraste para a timeline.'
                });
            }
        }

        return jsonOk({
            success: !!ok,
            path: f.fsName,
            modo: modo,
            cuesOnDisk: cuesOnDisk,
            sequence: seq.name
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ============================================================
// HELPERS
// ============================================================

function countSrtCuesExt(fileObj) {
    try {
        fileObj.encoding = 'UTF-8';
        fileObj.open('r');
        var t = fileObj.read() || '';
        fileObj.close();
        var n = 0;
        var lines = t.split(/\r?\n/);
        var i;
        for (i = 0; i < lines.length; i++) {
            if (lines[i].indexOf('-->') >= 0) n++;
        }
        return n;
    } catch (e) {
        return -1;
    }
}

function findProjectItemByPathExt(filePath) {
    var proj = app.project;
    if (!proj) return null;
    var target = toWinPath(filePath).toLowerCase();

    function search(items) {
        var i, item;
        for (i = 0; i < items.numItems; i++) {
            item = items[i];
            try {
                if (item.type === ProjectItemType.BIN) {
                    var found = search(item.children);
                    if (found) return found;
                } else {
                    var mp = '';
                    try { mp = item.getMediaPath(); } catch (eM) { mp = ''; }
                    if (mp && toWinPath(mp).toLowerCase() === target) return item;
                }
            } catch (e) {}
        }
        return null;
    }

    return search(proj.rootItem.children);
}

function findProjectItemByNameExt(name) {
    var proj = app.project;
    if (!proj || !name) return null;
    var target = String(name).toLowerCase();

    function search(items) {
        var i, item;
        for (i = 0; i < items.numItems; i++) {
            item = items[i];
            try {
                if (item.type === ProjectItemType.BIN) {
                    var found = search(item.children);
                    if (found) return found;
                } else if (String(item.name || '').toLowerCase() === target) {
                    return item;
                }
            } catch (e) {}
        }
        return null;
    }

    return search(proj.rootItem.children);
}

function ensureVideoTracksExt(seq, minCount) {
    var current = seq.videoTracks.numTracks;
    if (current >= minCount) return current;
    var need = minCount - current;
    try {
        app.enableQE();
        var qeSeq = qe.project.getActiveSequence();
        qeSeq.addTracks(need, current, 0, 0);
    } catch (eQe) {}
    return seq.videoTracks.numTracks;
}

// ============================================================
// TEXT-BASED EDITING: playhead, fingerprint, ripple, paths
// ============================================================

var CUT_PADDING_SEC = 0.03; // 30ms

function obterCaminhoProjetoExt() {
    try {
        var proj = app.project;
        if (!proj) return jsonErr('Nenhum projeto aberto');
        var p = '';
        try { p = proj.path || ''; } catch (eP) { p = ''; }
        if (!p) {
            return jsonOk({
                saved: false,
                projectPath: '',
                projectDir: '',
                transcriptDir: '',
                name: proj.name || ''
            });
        }
        var f = new File(toWinPath(p));
        var dir = f.parent ? f.parent.fsName : '';
        var tdir = dir ? (dir.replace(/\\+$/, '') + '\\WhisperTranscript') : '';
        return jsonOk({
            saved: true,
            projectPath: toWinPath(p),
            projectDir: toWinPath(dir),
            transcriptDir: toWinPath(tdir),
            name: proj.name || f.name || ''
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

function garantirPastaTranscriptExt() {
    try {
        var info = JSON.parse(obterCaminhoProjetoExt());
        if (info.error) return jsonErr(info.error);
        if (!info.saved || !info.transcriptDir) {
            return jsonErr('Salve o projeto no Premiere para gravar o transcript na pasta do projeto.');
        }
        var folder = new Folder(toWinPath(info.transcriptDir));
        if (!folder.exists) {
            if (!folder.create()) {
                return jsonErr('Nao criou pasta: ' + info.transcriptDir);
            }
        }
        return jsonOk({
            success: true,
            transcriptDir: toWinPath(info.transcriptDir),
            projectDir: info.projectDir,
            sequenceName: (app.project.activeSequence ? app.project.activeSequence.name : '')
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

function obterPlayheadExt() {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');
        var t = seq.getPlayerPosition();
        var sec = 0;
        try { sec = t.seconds; } catch (eS) { sec = 0; }
        return jsonOk({ seconds: sec, ticks: String(t.ticks || '') });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

function setPlayheadExt(secondsStr) {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');
        var sec = parseFloat(secondsStr);
        if (isNaN(sec) || sec < 0) sec = 0;

        var zpSec = 0;
        try { if (seq.zeroPoint) zpSec = seq.zeroPoint.seconds; } catch (eZ) {}

        var t = new Time();
        t.seconds = sec;
        seq.setPlayerPosition(t.ticks);

        var actualSec = 0;
        try { actualSec = seq.getPlayerPosition().seconds; } catch (eA) {}

        logExt('setPlayheadExt: target=' + sec.toFixed(3) + 's -> setTicks=' + t.ticks + ' (actualPos=' + actualSec.toFixed(3) + 's, zeroPoint=' + zpSec.toFixed(3) + 's)');

        return jsonOk({ success: true, requestedSeconds: sec, actualSeconds: actualSec, zeroPointSec: zpSec });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

function setInOutPointsExt(startSecStr, endSecStr) {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');
        var startSec = parseFloat(startSecStr);
        var endSec = parseFloat(endSecStr);
        if (isNaN(startSec) || startSec < 0) startSec = 0;
        if (isNaN(endSec) || endSec <= startSec) endSec = startSec + 0.05;

        try {
            seq.setInPoint(startSec);
        } catch (eIn) {
            try {
                var tIn = new Time();
                tIn.seconds = startSec;
                seq.setInPoint(tIn);
            } catch (eIn2) {}
        }

        try {
            seq.setOutPoint(endSec);
        } catch (eOut) {
            try {
                var tOut = new Time();
                tOut.seconds = endSec;
                seq.setOutPoint(tOut);
            } catch (eOut2) {}
        }

        try {
            var tPos = new Time();
            tPos.seconds = startSec;
            seq.setPlayerPosition(tPos.ticks);
        } catch (ePos) {}

        logExt('setInOutPointsExt: In=' + startSec.toFixed(3) + 's, Out=' + endSec.toFixed(3) + 's');
        return jsonOk({ success: true, inSec: startSec, outSec: endSec });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ponytail: Simple QE extract on active sequence In/Out
function executarRippleDeleteSelecaoAtualExt() {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');
        if (typeof app.enableQE === 'function') app.enableQE();
        if (typeof qe !== 'undefined' && qe.project) {
            var qeSeq = qe.project.getActiveSequence();
            if (qeSeq) {
                qeSeq.extract();
                return jsonOk({ success: true, action: 'extract' });
            }
        }
        return jsonErr('qeSeq indisponivel');
    } catch (e) {
        return jsonErr('Erro no extract: ' + (e.message || String(e)));
    }
}

function getSecFromTimeObj(val) {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'number') return val;
    if (typeof val === 'object' && typeof val.seconds !== 'undefined') return parseFloat(val.seconds);
    if (typeof val === 'string') return parseFloat(val);
    return 0;
}

// ponytail: Genuine "Levantar" (Lift): Cuts segment at In/Out and moves clip to Track 2 (A2 / V2)
function executarLiftSelecaoAtualExt() {
    try {
        logExt('executarLiftSelecaoAtualExt: iniciado');
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        var startSec = seq.getInPoint ? getSecFromTimeObj(seq.getInPoint()) : 0;
        var endSec = seq.getOutPoint ? getSecFromTimeObj(seq.getOutPoint()) : 0;
        if (isNaN(startSec)) startSec = 0;
        if (isNaN(endSec)) endSec = 0;
        if (endSec <= startSec) return jsonErr('Ponto In/Out invalido para Lift: start=' + startSec + ', end=' + endSec);

        if (typeof app.enableQE === 'function') app.enableQE();
        var qeSeq = (typeof qe !== 'undefined' && qe.project) ? qe.project.getActiveSequence() : null;

        // Guarantee Track 2 exists for Audio & Video
        if (seq.audioTracks && seq.audioTracks.numTracks < 2) {
            try { if (qeSeq && qeSeq.addTracks) qeSeq.addTracks(0, 0, 1, 0); } catch (eAddA) {}
        }
        if (seq.videoTracks && seq.videoTracks.numTracks < 2) {
            try { if (qeSeq && qeSeq.addTracks) qeSeq.addTracks(1, 0, 0, 0); } catch (eAddV) {}
        }

        var movedCount = 0;
        var opSteps = 0;
        var slop = 0.15;

        // 1. Lift Audio Track
        if (seq.audioTracks && seq.audioTracks.numTracks >= 2) {
            try {
                var domA1 = seq.audioTracks[0];
                var domA2 = seq.audioTracks[1];
                var targetDomClipA = null;

                for (var ca = 0; ca < domA1.clips.numItems; ca++) {
                    var cA = domA1.clips[ca];
                    if (cA && parseFloat(cA.start.seconds) <= startSec + slop && parseFloat(cA.end.seconds) >= endSec - slop) {
                        targetDomClipA = cA;
                        break;
                    }
                }

                if (targetDomClipA && targetDomClipA.projectItem) {
                    var pItemA = targetDomClipA.projectItem;
                    var origStartA = parseFloat(targetDomClipA.start.seconds);
                    var origInA = parseFloat(targetDomClipA.inPoint.seconds);
                    var cutInA = origInA + (startSec - origStartA);
                    var cutOutA = cutInA + (endSec - startSec);

                    var fps = getSequenceFps(seq);
                    var tc0 = secondsToTimecode(startSec, fps);
                    var tc1 = secondsToTimecode(endSec, fps);

                    // Target ONLY Audio Track 0 (A1) for razoring to keep history clean
                    if (qeSeq) {
                        try { opSteps += qeRazorTargetedTracksAtTimecode(qeSeq, tc0, [0], []); } catch (eR1) {}
                        try { opSteps += qeRazorTargetedTracksAtTimecode(qeSeq, tc1, [0], []); } catch (eR2) {}
                    }

                    if (qeSeq) {
                        try {
                            var qeA1 = qeSeq.getAudioTrackAt(0);
                            if (qeA1) {
                                for (var qai = qeA1.numItems - 1; qai >= 0; qai--) {
                                    var qeItemA = qeA1.getItemAt(qai);
                                    if (qeItemA && qeItemInCutRange(qeItemA, startSec, endSec, slop)) {
                                        qeItemA.remove();
                                        movedCount++;
                                        opSteps++;
                                    }
                                }
                            }
                        } catch (eQeA) {
                            logExt('QE remove audio error: ' + (eQeA.message || eQeA));
                        }
                    }

                    if (domA2) {
                        try {
                            if (typeof domA2.overwriteClip === 'function') {
                                domA2.overwriteClip(pItemA, startSec);
                                opSteps++;
                            } else if (typeof domA2.insertClip === 'function') {
                                domA2.insertClip(pItemA, startSec);
                                opSteps++;
                            }
                            var newClipsA = domA2.clips;
                            if (newClipsA && newClipsA.numItems > 0) {
                                var newClipA = newClipsA[newClipsA.numItems - 1];
                                if (newClipA) {
                                    try {
                                        var tInA = new Time();
                                        tInA.seconds = cutInA;
                                        newClipA.inPoint = tInA;
                                    } catch (eInA) {}
                                    try {
                                        var tOutA = new Time();
                                        tOutA.seconds = cutOutA;
                                        newClipA.outPoint = tOutA;
                                    } catch (eOutA) {}
                                    try {
                                        var tEndA = new Time();
                                        tEndA.seconds = startSec + (endSec - startSec);
                                        newClipA.end = tEndA;
                                    } catch (eEndA) {}
                                }
                            }
                        } catch (eOwA) {
                            logExt('DOM A2 overwrite error: ' + (eOwA.message || eOwA));
                        }
                    }
                }
            } catch (eErrA) {
                logExt('Lift audio main error: ' + (eErrA.message || eErrA));
            }
        }

        // 2. Lift Video Track
        if (seq.videoTracks && seq.videoTracks.numTracks >= 2) {
            try {
                var domV1 = seq.videoTracks[0];
                var domV2 = seq.videoTracks[1];
                var targetDomClipV = null;

                for (var cv = 0; cv < domV1.clips.numItems; cv++) {
                    var cV = domV1.clips[cv];
                    if (cV && parseFloat(cV.start.seconds) <= startSec + slop && parseFloat(cV.end.seconds) >= endSec - slop) {
                        targetDomClipV = cV;
                        break;
                    }
                }

                if (targetDomClipV && targetDomClipV.projectItem) {
                    var pItemV = targetDomClipV.projectItem;
                    var origStartV = parseFloat(targetDomClipV.start.seconds);
                    var origInV = parseFloat(targetDomClipV.inPoint.seconds);
                    var cutInV = origInV + (startSec - origStartV);
                    var cutOutV = cutInV + (endSec - startSec);

                    var fpsV = getSequenceFps(seq);
                    var tc0V = secondsToTimecode(startSec, fpsV);
                    var tc1V = secondsToTimecode(endSec, fpsV);

                    // Target ONLY Video Track 0 (V1) for razoring
                    if (qeSeq) {
                        try { opSteps += qeRazorTargetedTracksAtTimecode(qeSeq, tc0V, [], [0]); } catch (eR1V) {}
                        try { opSteps += qeRazorTargetedTracksAtTimecode(qeSeq, tc1V, [], [0]); } catch (eR2V) {}
                    }

                    if (qeSeq) {
                        try {
                            var qeV1 = qeSeq.getVideoTrackAt(0);
                            if (qeV1) {
                                for (var qvi = qeV1.numItems - 1; qvi >= 0; qvi--) {
                                    var qeItemV = qeV1.getItemAt(qvi);
                                    if (qeItemV && qeItemInCutRange(qeItemV, startSec, endSec, slop)) {
                                        qeItemV.remove();
                                        movedCount++;
                                        opSteps++;
                                    }
                                }
                            }
                        } catch (eQeV) {
                            logExt('QE remove video error: ' + (eQeV.message || eQeV));
                        }
                    }

                    if (domV2) {
                        try {
                            if (typeof domV2.overwriteClip === 'function') {
                                domV2.overwriteClip(pItemV, startSec);
                                opSteps++;
                            } else if (typeof domV2.insertClip === 'function') {
                                domV2.insertClip(pItemV, startSec);
                                opSteps++;
                            }
                            var newClipsV = domV2.clips;
                            if (newClipsV && newClipsV.numItems > 0) {
                                var newClipV = newClipsV[newClipsV.numItems - 1];
                                if (newClipV) {
                                    try {
                                        var tInV = new Time();
                                        tInV.seconds = cutInV;
                                        newClipV.inPoint = tInV;
                                    } catch (eInV) {}
                                    try {
                                        var tOutV = new Time();
                                        tOutV.seconds = cutOutV;
                                        newClipV.outPoint = tOutV;
                                    } catch (eOutV) {}
                                    try {
                                        var tEndV = new Time();
                                        tEndV.seconds = startSec + (endSec - startSec);
                                        newClipV.end = tEndV;
                                    } catch (eEndV) {}
                                }
                            }
                        } catch (eOwV) {
                            logExt('DOM V2 overwrite error: ' + (eOwV.message || eOwV));
                        }
                    }
                }
            } catch (eErrV) {
                logExt('Lift video main error: ' + (eErrV.message || eErrV));
            }
        }

        if (opSteps < 1) opSteps = 1;
        logExt('executarLiftSelecaoAtualExt: movedCount=' + movedCount + ' opSteps=' + opSteps + ' In=' + startSec.toFixed(3) + ' Out=' + endSec.toFixed(3));
        return jsonOk({ success: true, action: 'lift_moved_to_track_2', moved: movedCount, stepsCount: opSteps });
    } catch (e) {
        return jsonErr('Erro no lift: ' + (e.message || String(e)));
    }
}

function executarUndoExt(stepsStr) {
    try {
        var steps = parseInt(stepsStr, 10);
        if (isNaN(steps) || steps < 1) steps = 1;
        if (steps > 30) steps = 30;

        if (typeof app.enableQE === 'function') app.enableQE();

        var undone = 0;
        for (var s = 0; s < steps; s++) {
            var stepDone = false;
            if (typeof qe !== 'undefined' && qe.project && typeof qe.project.undo === 'function') {
                try {
                    qe.project.undo();
                    undone++;
                    stepDone = true;
                } catch (eQe) {}
            }
            if (!stepDone) {
                var cmdNames = ["Undo", "Desfazer", "Edit > Undo", "Editar > Desfazer"];
                for (var i = 0; i < cmdNames.length; i++) {
                    try {
                        var cid = app.findCmdID ? app.findCmdID(cmdNames[i]) : 0;
                        if (cid && cid > 0) {
                            app.executeCommand(cid);
                            undone++;
                            stepDone = true;
                            break;
                        }
                    } catch (eC) {}
                }
            }
        }
        logExt('executarUndoExt: ' + undone + ' undo step(s) executed (requested ' + steps + ')');
        return jsonOk({ success: true, action: 'qe_undo', steps: undone });
    } catch (e) {
        return jsonErr('Erro no undo: ' + (e.message || String(e)));
    }
}

function executarRedoExt() {
    try {
        if (typeof app.enableQE === 'function') app.enableQE();

        if (typeof qe !== 'undefined' && qe.project && typeof qe.project.redo === 'function') {
            try {
                qe.project.redo();
                logExt('executarRedoExt: QE redo executed');
                return jsonOk({ success: true, action: 'qe_redo' });
            } catch (eQe) {}
        }

        var cmdNames = ["Redo", "Refazer", "Edit > Redo", "Editar > Refazer"];
        for (var i = 0; i < cmdNames.length; i++) {
            try {
                var cid = app.findCmdID ? app.findCmdID(cmdNames[i]) : 0;
                if (cid && cid > 0) {
                    app.executeCommand(cid);
                    logExt('executarRedoExt: app.executeCommand(' + cmdNames[i] + ') executed');
                    return jsonOk({ success: true, action: 'cmd_redo', cmd: cmdNames[i], id: cid });
                }
            } catch (eC) {}
        }

        return jsonErr('Redo nao disponivel no Premiere');
    } catch (e) {
        return jsonErr('Erro no redo: ' + (e.message || String(e)));
    }
}

function diagnosticarTimecodeExt() {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        var info = {
            sequenceName: seq.name,
            zeroPointSec: 0,
            zeroPointTicks: '',
            inPointSec: null,
            outPointSec: null,
            playheadSec: 0,
            playheadTicks: '',
            fps: getSequenceFps(seq),
            audioClips: [],
            videoClips: []
        };

        try {
            if (seq.zeroPoint) {
                info.zeroPointSec = seq.zeroPoint.seconds || 0;
                info.zeroPointTicks = String(seq.zeroPoint.ticks || '');
            }
        } catch (eZ) {}

        try {
            var inp = seq.getInPoint();
            if (inp) info.inPointSec = inp.seconds;
        } catch (eI) {}

        try {
            var outp = seq.getOutPoint();
            if (outp) info.outPointSec = outp.seconds;
        } catch (eO) {}

        try {
            var pos = seq.getPlayerPosition();
            if (pos) {
                info.playheadSec = pos.seconds;
                info.playheadTicks = String(pos.ticks || '');
            }
        } catch (eP) {}

        function inspectTrackClips(tracks) {
            var arr = [];
            if (!tracks) return arr;
            var t, c;
            for (t = 0; t < tracks.numTracks; t++) {
                var track = tracks[t];
                if (!track || !track.clips) continue;
                for (c = 0; c < track.clips.numItems; c++) {
                    try {
                        var clip = track.clips[c];
                        if (!clip) continue;
                        var itemPath = '';
                        try { itemPath = clip.projectItem ? clip.projectItem.getMediaPath() : ''; } catch (eM) {}
                        arr.push({
                            track: t,
                            clipIndex: c,
                            name: clip.name || '',
                            startSec: clip.start ? clip.start.seconds : 0,
                            endSec: clip.end ? clip.end.seconds : 0,
                            inPointSec: clip.inPoint ? clip.inPoint.seconds : 0,
                            outPointSec: clip.outPoint ? clip.outPoint.seconds : 0,
                            durationSec: clip.duration ? clip.duration.seconds : 0,
                            mediaPath: itemPath
                        });
                    } catch (eC) {}
                }
            }
            return arr;
        }

        info.audioClips = inspectTrackClips(seq.audioTracks);
        info.videoClips = inspectTrackClips(seq.videoTracks);

        logExt('DIAGNOSTICO: Seq="' + info.sequenceName + '" zeroPoint=' + info.zeroPointSec.toFixed(3) + 's' +
            ' In=' + (info.inPointSec != null ? info.inPointSec.toFixed(3) + 's' : 'none') +
            ' Out=' + (info.outPointSec != null ? info.outPointSec.toFixed(3) + 's' : 'none') +
            ' Playhead=' + info.playheadSec.toFixed(3) + 's' +
            ' AudioClips=' + info.audioClips.length + ' VideoClips=' + info.videoClips.length);

        return jsonOk(info);
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// Premiere usa 254016000000 ticks por segundo na maioria das versões
var TICKS_PER_SECOND = 254016000000;

function secondsToTicksStr(sec) {
    var s = Math.max(0, parseFloat(sec) || 0);
    try {
        var t = new Time();
        t.seconds = s;
        if (t.ticks !== undefined && t.ticks !== null && String(t.ticks) !== '') {
            return String(t.ticks);
        }
    } catch (eT) {}
    return String(Math.round(s * TICKS_PER_SECOND));
}

function ticksToSeconds(ticks) {
    try {
        var n = parseFloat(ticks);
        if (isNaN(n)) return 0;
        return n / TICKS_PER_SECOND;
    } catch (e) {
        return 0;
    }
}

function getSequenceFps(seq) {
    try {
        if (seq && seq.timebase) {
            var tb = parseFloat(seq.timebase);
            if (tb > 100) return TICKS_PER_SECOND / tb;
        }
    } catch (e1) {}
    return 29.97;
}

function snapSecToFrame(sec, fps) {
    if (!fps || fps < 1) fps = 30;
    return Math.round(sec * fps) / fps;
}

/** Snap para DENTRO do range (não come frame extra nas pontas). */
function snapSecToFrameInwardStart(sec, fps) {
    if (!fps || fps < 1) fps = 30;
    return Math.ceil(Math.max(0, sec) * fps - 1e-9) / fps;
}

function snapSecToFrameInwardEnd(sec, fps) {
    if (!fps || fps < 1) fps = 30;
    return Math.floor(sec * fps + 1e-9) / fps;
}

/**
 * QE razor() exige timecode "HH:MM:SS:FF" (não ticks!).
 * Formato non-drop.
 */
function secondsToTimecode(sec, fps) {
    if (!fps || fps < 1) fps = 30;
    var fpsR = Math.round(fps);
    // para 23.976 / 29.97 usar fps real no cálculo de frames
    var totalFrames = Math.round(Math.max(0, sec) * fps);
    var ff = totalFrames % fpsR;
    if (ff < 0) ff = 0;
    var totalSecs = Math.floor(totalFrames / fpsR);
    var ss = totalSecs % 60;
    var totalMins = Math.floor(totalSecs / 60);
    var mm = totalMins % 60;
    var hh = Math.floor(totalMins / 60);
    function pad(n) {
        n = Math.floor(Math.abs(n));
        return (n < 10 ? '0' : '') + n;
    }
    return pad(hh) + ':' + pad(mm) + ':' + pad(ss) + ':' + pad(ff);
}

function sequenceDurationSec(seq) {
    try {
        if (!seq) return 0;
        // seq.end é string de ticks em muitas versões
        if (seq.end !== undefined && seq.end !== null) {
            if (typeof seq.end === 'object' && seq.end.seconds != null) {
                return parseFloat(seq.end.seconds);
            }
            var n = parseFloat(seq.end);
            if (!isNaN(n)) {
                // se for ticks grande
                if (n > 100000) return n / TICKS_PER_SECOND;
                return n;
            }
        }
    } catch (e) {}
    return 0;
}

/**
 * Lista clips que cobrem um instante (debug).
 */
function diagnoseAtTimeExt(secStr) {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia');
        var sec = parseFloat(secStr);
        var hits = [];
        function scan(tracks, kind) {
            if (!tracks) return;
            var ti, ci;
            for (ti = 0; ti < tracks.numTracks; ti++) {
                var track = tracks[ti];
                if (!track || !track.clips) continue;
                for (ci = 0; ci < track.clips.numItems; ci++) {
                    try {
                        var clip = track.clips[ci];
                        var cs = clip.start.seconds;
                        var ce = clip.end.seconds;
                        if (sec >= cs - 0.001 && sec < ce + 0.001) {
                            hits.push({
                                kind: kind,
                                track: ti,
                                name: clip.name || '',
                                start: cs,
                                end: ce
                            });
                        }
                    } catch (eC) {}
                }
            }
        }
        scan(seq.videoTracks, 'V');
        scan(seq.audioTracks, 'A');
        return jsonOk({
            seconds: sec,
            fps: getSequenceFps(seq),
            timecode: secondsToTimecode(sec, getSequenceFps(seq)),
            duration: sequenceDurationSec(seq),
            hits: hits,
            hitCount: hits.length
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

/**
 * Fingerprint barato da montagem — muda quando clips mudam.
 */
function getSequenceFingerprintExt() {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonOk({ name: null, fingerprint: '', duration: 0, playhead: 0 });

        var parts = [];
        var duration = 0;
        try { duration = seq.end ? seq.end.seconds : 0; } catch (eD) {}
        parts.push('n=' + seq.name);
        parts.push('d=' + duration.toFixed(3));

        function scanTracks(tracks, prefix) {
            if (!tracks) return;
            var ti, ci;
            try {
                parts.push(prefix + 'T=' + tracks.numTracks);
                for (ti = 0; ti < tracks.numTracks; ti++) {
                    var track = tracks[ti];
                    if (!track || !track.clips) continue;
                    parts.push(prefix + ti + 'c=' + track.clips.numItems);
                    for (ci = 0; ci < track.clips.numItems; ci++) {
                        try {
                            var clip = track.clips[ci];
                            var st = clip.start ? clip.start.seconds : 0;
                            var en = clip.end ? clip.end.seconds : 0;
                            var inn = 0;
                            var outt = 0;
                            try { inn = clip.inPoint ? clip.inPoint.seconds : 0; } catch (eI) {}
                            try { outt = clip.outPoint ? clip.outPoint.seconds : 0; } catch (eO) {}
                            parts.push(
                                prefix + ti + '.' + ci + '=' +
                                st.toFixed(3) + '-' + en.toFixed(3) +
                                ':' + inn.toFixed(3) + '-' + outt.toFixed(3)
                            );
                        } catch (eC) {}
                    }
                }
            } catch (eT) {}
        }

        scanTracks(seq.videoTracks, 'V');
        scanTracks(seq.audioTracks, 'A');

        var playhead = 0;
        try { playhead = seq.getPlayerPosition().seconds; } catch (eP) {}

        var fp = parts.join('|');
        // hash simples (não crypto)
        var h = 0;
        var i;
        for (i = 0; i < fp.length; i++) {
            h = ((h << 5) - h) + fp.charCodeAt(i);
            h = h & h;
        }

        return jsonOk({
            name: seq.name,
            fingerprint: String(h),
            duration: duration,
            playhead: playhead,
            videoTracks: seq.videoTracks ? seq.videoTracks.numTracks : 0,
            audioTracks: seq.audioTracks ? seq.audioTracks.numTracks : 0
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

function getTimelineClipsExt() {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        var duration = 0;
        try { duration = seq.end ? seq.end.seconds : 0; } catch (eD) {}

        var clips = [];
        function collect(tracks, isAudio) {
            if (!tracks) return;
            var t, c;
            for (t = 0; t < tracks.numTracks; t++) {
                var track = tracks[t];
                if (!track || !track.clips) continue;
                for (c = 0; c < track.clips.numItems; c++) {
                    try {
                        var clip = track.clips[c];
                        if (!clip) continue;
                        var st = clip.start ? clip.start.seconds : 0;
                        var en = clip.end ? clip.end.seconds : 0;
                        var name = clip.name || '';
                        var id = (clip.nodeId ? String(clip.nodeId) : '') || (name + '_' + st.toFixed(3));
                        clips.push({
                            id: id,
                            name: name,
                            start: st,
                            end: en,
                            duration: en - st,
                            track: (isAudio ? 'A' : 'V') + (t + 1)
                        });
                    } catch (eC) {}
                }
            }
        }

        collect(seq.audioTracks, true);
        collect(seq.videoTracks, false);

        return jsonOk({
            success: true,
            sequenceName: seq.name,
            duration: duration,
            clips: clips
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

/**
 * Força export mix WAV da sequence (modo sequence_mix).
 */
function exportarMixSequenceExt() {
    try {
        var proj = app.project;
        if (!proj) return jsonErr('Nenhum projeto aberto');
        var seq = proj.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');
        var exported = exportSequenceAsWav(seq);
        if (!exported.success) return jsonErr(exported.error || 'Falha no export mix');
        g_ultimoAudioPath = exported.audioPath;
        return jsonOk({
            success: true,
            audioPath: exported.audioPath,
            method: exported.method || 'export_mix',
            mode: 'sequence_mix'
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

/**
 * mode: "auto" | "mix" | "source"
 */
function obterAudioPathModeExt(mode) {
    mode = String(mode || 'auto');
    if (mode === 'mix') return exportarMixSequenceExt();
    if (mode === 'source' || mode === 'auto') {
        // reutiliza lógica existente; em source tenta mídia, em auto idem
        return obterAudioPathExt();
    }
    return obterAudioPathExt();
function qeRazorTargetedTracksAtTimecode(qeSeq, tc, audioIndices, videoIndices) {
    var nRazor = 0;
    audioIndices = audioIndices || [0];
    videoIndices = videoIndices || [0];
    var i;
    for (i = 0; i < audioIndices.length; i++) {
        try {
            var at = qeSeq.getAudioTrackAt(audioIndices[i]);
            if (at) {
                try { if (at.isLocked && at.isLocked()) continue; } catch (eL) {}
                at.razor(tc);
                nRazor++;
            }
        } catch (eA) {}
    }
    for (i = 0; i < videoIndices.length; i++) {
        try {
            var vt = qeSeq.getVideoTrackAt(videoIndices[i]);
            if (vt) {
                try { if (vt.isLocked && vt.isLocked()) continue; } catch (eLv) {}
                vt.razor(tc);
                nRazor++;
            }
        } catch (eV) {}
    }
    return nRazor;
}

/**
 * Razor QE — ARGUMENTO É TIMECODE "HH:MM:SS:FF", não ticks.
 */
function qeRazorAllAtTimecode(qeSeq, tc) {
    var nRazor = 0;
    var errors = [];
    var vi, ai;
    try {
        for (vi = 0; vi < qeSeq.numVideoTracks; vi++) {
            try {
                var vt = qeSeq.getVideoTrackAt(vi);
                if (!vt) continue;
                try { if (vt.isLocked && vt.isLocked()) continue; } catch (eL) {}
                vt.razor(tc);
                nRazor++;
            } catch (eV) {
                errors.push('V' + vi + ':' + (eV.message || eV));
            }
        }
        for (ai = 0; ai < qeSeq.numAudioTracks; ai++) {
            try {
                var at = qeSeq.getAudioTrackAt(ai);
                if (!at) continue;
                try { if (at.isLocked && at.isLocked()) continue; } catch (eL2) {}
                at.razor(tc);
                nRazor++;
            } catch (eA) {
                errors.push('A' + ai + ':' + (eA.message || eA));
            }
        }
    } catch (e) {
        errors.push(String(e.message || e));
    }
    return { count: nRazor, errors: errors };
}

function qeItemSecs(qeTimeObj) {
    if (!qeTimeObj) return 0;
    try {
        if (qeTimeObj.secs !== undefined && qeTimeObj.secs !== null) return parseFloat(qeTimeObj.secs);
    } catch (e0) {}
    try {
        if (qeTimeObj.seconds !== undefined) return parseFloat(qeTimeObj.seconds);
    } catch (e1) {}
    try {
        if (qeTimeObj.ticks !== undefined) return ticksToSeconds(qeTimeObj.ticks);
    } catch (e2) {}
    return 0;
}

function qeItemInCutRange(item, cutStart, cutEnd, slop) {
    if (!item) return false;
    if (slop == null) slop = 0.06;
    var cs = qeItemSecs(item.start);
    var ce = qeItemSecs(item.end);
    var mid = (cs + ce) / 2;
    var dur = ce - cs;
    var cutDur = cutEnd - cutStart;
    if (cs >= cutStart - slop && ce <= cutEnd + slop) return true;
    if (mid > cutStart - slop && mid < cutEnd + slop && dur <= cutDur + 0.25) return true;
    if (Math.abs(cs - cutStart) <= slop && ce <= cutEnd + slop + 0.12) return true;
    return false;
}

function qeRemoveItemsInRange(qeSeq, cutStart, cutEnd) {
    var removed = 0;
    var slop = 0.1;

    function sweepTrack(track) {
        if (!track) return;
        try { if (track.isLocked && track.isLocked()) return; } catch (eL) {}
        var safety = 0;
        var found = true;
        while (found && safety < 800) {
            found = false;
            safety++;
            var n = 0;
            try { n = track.numItems; } catch (eN) { return; }
            var i;
            for (i = n - 1; i >= 0; i--) {
                try {
                    var item = null;
                    try { item = track.getItemAt(i); } catch (eG) { item = null; }
                    if (!item) continue;
                    if (qeItemInCutRange(item, cutStart, cutEnd, slop)) {
                        try {
                            item.remove();
                            removed++;
                            found = true;
                            break;
                        } catch (eRm) {
                            logExt('QE remove fail: ' + (eRm.message || eRm));
                        }
                    }
                } catch (eI) {}
            }
        }
    }

    var vi, ai;
    try {
        for (vi = 0; vi < qeSeq.numVideoTracks; vi++) {
            try { sweepTrack(qeSeq.getVideoTrackAt(vi)); } catch (eV) {}
        }
        for (ai = 0; ai < qeSeq.numAudioTracks; ai++) {
            try { sweepTrack(qeSeq.getAudioTrackAt(ai)); } catch (eA) {}
        }
    } catch (e) {
        logExt('qeRemoveItemsInRange: ' + (e.message || e));
    }
    return removed;
}

function domRemoveItemsInRange(seq, cutStart, cutEnd) {
    var removed = 0;
    var slop = 0.1;
    var cutDur = cutEnd - cutStart;

    function sweep(tracks) {
        if (!tracks) return;
        var ti, ci;
        for (ti = 0; ti < tracks.numTracks; ti++) {
            try {
                var track = tracks[ti];
                if (!track || !track.clips) continue;
                for (ci = track.clips.numItems - 1; ci >= 0; ci--) {
                    try {
                        var clip = track.clips[ci];
                        if (!clip) continue;
                        var cs = clip.start.seconds;
                        var ce = clip.end.seconds;
                        var mid = (cs + ce) / 2;
                        var dur = ce - cs;
                        var hit =
                            (cs >= cutStart - slop && ce <= cutEnd + slop) ||
                            (mid > cutStart && mid < cutEnd && dur <= cutDur + 0.3);
                        if (!hit) continue;
                        try {
                            clip.remove(true, true);
                            removed++;
                        } catch (e1) {
                            try {
                                clip.remove(true, false);
                                removed++;
                            } catch (e2) {}
                        }
                    } catch (eC) {}
                }
            } catch (eT) {}
        }
    }

    sweep(seq.videoTracks);
    sweep(seq.audioTracks);
    return removed;
}

/**
 * Estratégia principal: In/Out da sequence + QE extract() (ripple).
 * setInPoint/setOutPoint no DOM aceitam segundos (docs Adobe).
 */
function tryExtractInOut(seq, qeSeq, cutStart, cutEnd) {
    var info = { ok: false, method: 'extract', error: '' };
    try {
        // salva in/out atuais
        var prevIn = null;
        var prevOut = null;
        try { prevIn = seq.getInPointAsTime(); } catch (eI) {}
        try { prevOut = seq.getOutPointAsTime(); } catch (eO) {}

        // DOM setIn/Out em segundos
        try {
            seq.setInPoint(cutStart);
            seq.setOutPoint(cutEnd);
        } catch (eDom) {
            // tenta Time object
            try {
                var tIn = new Time();
                tIn.seconds = cutStart;
                var tOut = new Time();
                tOut.seconds = cutEnd;
                seq.setInPoint(tIn);
                seq.setOutPoint(tOut);
            } catch (eDom2) {
                info.error = 'setInOut: ' + (eDom2.message || eDom.message || eDom);
                return info;
            }
        }

        // QE extract
        var extracted = false;
        if (qeSeq) {
            try {
                // algumas builds: extract() sem args
                qeSeq.extract();
                extracted = true;
                info.method = 'qe_extract';
            } catch (eEx1) {
                try {
                    qeSeq.extract(true);
                    extracted = true;
                    info.method = 'qe_extract_true';
                } catch (eEx2) {
                    try {
                        // set in/out no QE com timecode e extract
                        var fps = getSequenceFps(seq);
                        qeSeq.setInPoint(secondsToTimecode(cutStart, fps));
                        qeSeq.setOutPoint(secondsToTimecode(cutEnd, fps));
                        qeSeq.extract();
                        extracted = true;
                        info.method = 'qe_tc_extract';
                    } catch (eEx3) {
                        info.error = 'extract: ' + (eEx3.message || eEx2.message || eEx1.message || eEx1);
                    }
                }
            }
        }

        // restaura in/out anteriores (best effort)
        try {
            if (prevIn && prevIn.seconds != null) seq.setInPoint(prevIn.seconds);
            if (prevOut && prevOut.seconds != null) seq.setOutPoint(prevOut.seconds);
        } catch (eRest) {}

        info.ok = extracted;
        return info;
    } catch (e) {
        info.error = String(e.message || e);
        return info;
    }
}

/**
 * Ripple delete de um range em TODAS as trilhas (B-roll incluso).
 * Usa: 1) extract in/out  2) razor TIMECODE + remove  3) DOM remove
 * Sucesso medido por encurtamento da sequence e/ou clips removidos.
 */
function arrayContains(arr, val) {
    if (!arr) return false;
    for (var i = 0; i < arr.length; i++) {
        if (arr[i] === val) return true;
    }
    return false;
}

/**
 * startSecStr, endSecStr, paddingMsStr, snapModeStr ('in'|'out'), trackPayloadJson
 * - out: expande com pad e arredonda (bom p/ silêncios)
 * - in: pad mínimo e snap para DENTRO (bom p/ palavras — não come a vizinha)
 */
function rippleDeleteRangeExt(startSecStr, endSecStr, paddingMsStr, snapModeStr, trackPayloadJson) {
    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        var startSec = parseFloat(startSecStr);
        var endSec = parseFloat(endSecStr);
        var padMs = parseFloat(paddingMsStr);
        if (isNaN(padMs)) padMs = 0;
        var pad = padMs / 1000.0;
        var snapMode = String(snapModeStr || 'out').toLowerCase();
        if (snapMode !== 'in') snapMode = 'out';

        if (isNaN(startSec) || isNaN(endSec) || endSec <= startSec) {
            return jsonErr('Range invalido: ' + startSecStr + ' - ' + endSecStr);
        }

        var trackPayload = null;
        if (trackPayloadJson) {
            try {
                trackPayload = (typeof trackPayloadJson === 'string')
                    ? JSON.parse(trackPayloadJson)
                    : trackPayloadJson;
            } catch (eP) {
                logExt('Payload parse warning: ' + (eP.message || eP));
            }
        }

        var includeLinkedVideo = trackPayload ? !!trackPayload.includeLinkedVideo : false;
        var targetAudioTracks = (trackPayload && Array.isArray(trackPayload.audioTracks)) ? trackPayload.audioTracks : [1];
        var targetVideoTracks = (trackPayload && Array.isArray(trackPayload.videoTracks)) ? trackPayload.videoTracks : (includeLinkedVideo ? [1] : []);

        var originalVideoLocks = [];
        if (seq.videoTracks) {
            for (var v = 0; v < seq.videoTracks.numTracks; v++) {
                originalVideoLocks.push(seq.videoTracks[v].locked);
                var vTrackNum = v + 1;
                var shouldVUnlocked = includeLinkedVideo && arrayContains(targetVideoTracks, vTrackNum);
                seq.videoTracks[v].locked = !shouldVUnlocked;
            }
        }

        var originalAudioLocks = [];
        if (seq.audioTracks) {
            for (var a = 0; a < seq.audioTracks.numTracks; a++) {
                originalAudioLocks.push(seq.audioTracks[a].locked);
                var aTrackNum = a + 1;
                var shouldAUnlocked = arrayContains(targetAudioTracks, aTrackNum);
                seq.audioTracks[a].locked = !shouldAUnlocked;
            }
        }

        try {
            var fps = getSequenceFps(seq);
            var cutStart;
            var cutEnd;
            if (snapMode === 'in') {
                // palavras: não expandir; snap para dentro do intervalo
                cutStart = snapSecToFrameInwardStart(Math.max(0, startSec - pad), fps);
                cutEnd = snapSecToFrameInwardEnd(endSec + pad, fps);
                if (cutEnd <= cutStart) {
                    // garante pelo menos 1 frame
                    cutStart = snapSecToFrameInwardStart(startSec, fps);
                    cutEnd = cutStart + (1.0 / Math.max(fps, 1));
                }
            } else {
                // silêncios: pad + arredondamento normal
                cutStart = snapSecToFrame(Math.max(0, startSec - pad), fps);
                cutEnd = snapSecToFrame(endSec + pad, fps);
                if (cutEnd <= cutStart) cutEnd = cutStart + (1.0 / Math.max(fps, 1));
            }
            var duration = cutEnd - cutStart;

            var durBefore = sequenceDurationSec(seq);
            var tc0 = secondsToTimecode(cutStart, fps);
            var tc1 = secondsToTimecode(cutEnd, fps);

            logExt('Ripple ' + cutStart.toFixed(3) + '→' + cutEnd.toFixed(3) +
                ' tc=' + tc0 + '..' + tc1 + ' fps=' + fps.toFixed(3) +
                ' snap=' + snapMode + ' padMs=' + padMs + ' durSeq=' + durBefore.toFixed(3));

            var usedQe = false;
            var razorCount = 0;
            var removedQe = 0;
            var removedDom = 0;
            var method = '';
            var notes = [];

            var qeSeq = null;
            try {
                app.enableQE();
                qeSeq = qe.project.getActiveSequence();
                usedQe = !!qeSeq;
            } catch (eQe0) {
                notes.push('enableQE: ' + (eQe0.message || eQe0));
            }

            // --- 1) EXTRACT (melhor para ripple de range) ---
            var durAfterExtract = durBefore;
            if (qeSeq) {
                var ex = tryExtractInOut(seq, qeSeq, cutStart, cutEnd);
                if (ex.ok) {
                    method = ex.method;
                    durAfterExtract = sequenceDurationSec(seq);
                    var shrunk = durBefore - durAfterExtract;
                    notes.push('extract shrunk=' + shrunk.toFixed(3) + 's');
                    // se encolheu perto da duração do corte, sucesso
                    if (shrunk >= duration * 0.4 || shrunk >= 0.05) {
                        try {
                            var tp = new Time();
                            tp.seconds = cutStart;
                            seq.setPlayerPosition(tp.ticks);
                        } catch (ePh0) {}
                        return jsonOk({
                            success: true,
                            removed: 1,
                            removedQe: 1,
                            removedDom: 0,
                            razorCount: 0,
                            cutStart: cutStart,
                            cutEnd: cutEnd,
                            duration: duration,
                            usedQe: true,
                            method: method,
                            paddingMs: padMs,
                            durBefore: durBefore,
                            durAfter: durAfterExtract,
                            timecode0: tc0,
                            timecode1: tc1,
                            notes: notes.join(' | '),
                            warning: ''
                        });
                    }
                    notes.push('extract nao encolheu o suficiente');
                } else if (ex.error) {
                    notes.push(ex.error);
                }
            }

            // --- 2) RAZOR com TIMECODE + remove pedaços ---
            if (qeSeq) {
                var r0 = qeRazorAllAtTimecode(qeSeq, tc0);
                var r1 = qeRazorAllAtTimecode(qeSeq, tc1);
                razorCount = r0.count + r1.count;
                if (r0.errors.length) notes.push('razor0: ' + r0.errors.join(','));
                if (r1.errors.length) notes.push('razor1: ' + r1.errors.join(','));
                removedQe = qeRemoveItemsInRange(qeSeq, cutStart, cutEnd);
                if (removedQe > 0) method = (method ? method + '+' : '') + 'qe_tc_razor_remove';
            }

            removedDom = domRemoveItemsInRange(seq, cutStart, cutEnd);
            if (removedDom > 0) method = (method ? method + '+' : '') + 'dom_remove';

            var durAfter = sequenceDurationSec(seq);
            var shrunk2 = durBefore - durAfter;
            var removed = removedQe + removedDom;
            // se duration encolheu mesmo sem contagem de remove, conta como sucesso
            if (removed === 0 && shrunk2 >= duration * 0.4) {
                removed = 1;
                method = (method ? method + '+' : '') + 'duration_shrink';
            }

            try {
                var tp2 = new Time();
                tp2.seconds = cutStart;
                seq.setPlayerPosition(tp2.ticks);
            } catch (ePh) {}

            var ok = removed > 0 || shrunk2 >= 0.05;
            logExt('Ripple done removed=' + removed + ' shrunk=' + shrunk2.toFixed(3) +
                ' razor=' + razorCount + ' method=' + method + ' | ' + notes.join(' | '));

            return jsonOk({
                success: ok,
                removed: removed,
                removedQe: removedQe,
                removedDom: removedDom,
                razorCount: razorCount,
                cutStart: cutStart,
                cutEnd: cutEnd,
                duration: duration,
                usedQe: usedQe,
                method: method || 'none',
                paddingMs: padMs,
                durBefore: durBefore,
                durAfter: durAfter,
                timecode0: tc0,
                timecode1: tc1,
                notes: notes.join(' | '),
                warning: ok ? '' :
                    'Falha no corte. tc=' + tc0 + '..' + tc1 +
                    ' fps=' + fps.toFixed(2) +
                    ' hits? use diagnose. ' + notes.join(' | ')
            });
        } finally {
            if (seq.videoTracks) {
                for (var vR = 0; vR < seq.videoTracks.numTracks && vR < originalVideoLocks.length; vR++) {
                    try { seq.videoTracks[vR].locked = originalVideoLocks[vR]; } catch (eR1) {}
                }
            }
            if (seq.audioTracks) {
                for (var aR = 0; aR < seq.audioTracks.numTracks && aR < originalAudioLocks.length; aR++) {
                    try { seq.audioTracks[aR].locked = originalAudioLocks[aR]; } catch (eR2) {}
                }
            }
        }
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

/**
 * Vários ranges: do fim para o começo.
 */
function rippleDeleteRangesExt(rangesJson, paddingMsStr, snapModeStr, trackPayloadJson) {
    try {
        var ranges = JSON.parse(rangesJson);
        if (!ranges || !ranges.length) return jsonErr('Nenhum range');

        ranges.sort(function (a, b) {
            return parseFloat(b.start) - parseFloat(a.start);
        });

        var results = [];
        var totalRemoved = 0;
        var i;
        for (i = 0; i < ranges.length; i++) {
            var r = ranges[i];
            var oneStr = rippleDeleteRangeExt(String(r.start), String(r.end), paddingMsStr, snapModeStr, trackPayloadJson);
            var one;
            try { one = JSON.parse(oneStr); } catch (eP) { one = { error: String(oneStr) }; }
            results.push(one);
            if (one && one.removed) totalRemoved += parseInt(one.removed, 10) || 0;
        }
        return jsonOk({
            success: totalRemoved > 0,
            count: ranges.length,
            totalRemoved: totalRemoved,
            results: results
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

function executarBatchRangesExt(rangesJson, actionType, trackPayloadJson) {
    try {
        if (typeof app.enableQE === 'function') app.enableQE();
    } catch (eQe) {}

    try {
        var seq = app.project && app.project.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        var ranges = [];
        try {
            ranges = (typeof rangesJson === 'string') ? JSON.parse(rangesJson) : rangesJson;
        } catch (eR) {
            return jsonErr('JSON de ranges invalido: ' + (eR.message || eR));
        }

        if (!ranges || !ranges.length) {
            return jsonOk({ success: true, count: 0, totalRemoved: 0 });
        }

        var isLift = (actionType === 'lift');
        var trackPayload = null;
        if (trackPayloadJson) {
            try {
                trackPayload = (typeof trackPayloadJson === 'string') ? JSON.parse(trackPayloadJson) : trackPayloadJson;
            } catch (eP) {}
        }

        var includeLinkedVideo = trackPayload ? !!trackPayload.includeLinkedVideo : false;
        var targetAudioTracks = (trackPayload && Array.isArray(trackPayload.audioTracks)) ? trackPayload.audioTracks : [1];
        var targetVideoTracks = (trackPayload && Array.isArray(trackPayload.videoTracks)) ? trackPayload.videoTracks : (includeLinkedVideo ? [1] : []);

        var originalVideoLocks = [];
        if (seq.videoTracks) {
            for (var v = 0; v < seq.videoTracks.numTracks; v++) {
                originalVideoLocks.push(seq.videoTracks[v].locked);
                var vTrackNum = v + 1;
                var shouldVUnlocked = includeLinkedVideo && arrayContains(targetVideoTracks, vTrackNum);
                seq.videoTracks[v].locked = !shouldVUnlocked;
            }
        }

        var originalAudioLocks = [];
        if (seq.audioTracks) {
            for (var a = 0; a < seq.audioTracks.numTracks; a++) {
                originalAudioLocks.push(seq.audioTracks[a].locked);
                var aTrackNum = a + 1;
                var shouldAUnlocked = arrayContains(targetAudioTracks, aTrackNum);
                seq.audioTracks[a].locked = !shouldAUnlocked;
            }
        }

        var qeSeq = null;
        try {
            if (typeof qe !== 'undefined' && qe.project) {
                qeSeq = qe.project.getActiveSequence();
            }
        } catch (eQ) {}

        ranges.sort(function (a, b) {
            return parseFloat(b.start) - parseFloat(a.start);
        });

        var successCount = 0;
        var failCount = 0;

        for (var i = 0; i < ranges.length; i++) {
            var r = ranges[i];
            var startSec = parseFloat(r.start);
            var endSec = parseFloat(r.end);
            var padMs = parseFloat(r.paddingMs || 0);
            var pad = padMs / 1000.0;

            if (isNaN(startSec) || isNaN(endSec) || endSec <= startSec) continue;

            var cutStart = Math.max(0, startSec - pad);
            var cutEnd = endSec + pad;
            if (cutEnd <= cutStart) cutEnd = cutStart + 0.05;

            try {
                var tIn = new Time(); tIn.seconds = cutStart;
                var tOut = new Time(); tOut.seconds = cutEnd;
                seq.setInPoint(tIn);
                seq.setOutPoint(tOut);
            } catch (eSet) {
                try {
                    seq.setInPoint(cutStart);
                    seq.setOutPoint(cutEnd);
                } catch (eSet2) {}
            }

            var ok = false;
            if (qeSeq) {
                try {
                    if (isLift) {
                        qeSeq.lift();
                    } else {
                        qeSeq.extract();
                    }
                    ok = true;
                } catch (eOp1) {
                    logExt('qeSeq error: ' + (eOp1.message || eOp1));
                }
            }

            if (ok) successCount++; else failCount++;
        }

        if (seq.videoTracks) {
            for (var vR = 0; vR < seq.videoTracks.numTracks && vR < originalVideoLocks.length; vR++) {
                try { seq.videoTracks[vR].locked = originalVideoLocks[vR]; } catch (eR1) {}
            }
        }
        if (seq.audioTracks) {
            for (var aR = 0; aR < seq.audioTracks.numTracks && aR < originalAudioLocks.length; aR++) {
                try { seq.audioTracks[aR].locked = originalAudioLocks[aR]; } catch (eR2) {}
            }
        }

        logExt('executarBatchRangesExt: count=' + ranges.length + ' ok=' + successCount + ' fail=' + failCount);
        return jsonOk({ success: true, count: ranges.length, ok: successCount, fail: failCount });
    } catch (eMain) {
        return jsonErr('Erro no batch: ' + (eMain.message || String(eMain)));
    }
}

function whisperPingExt() {
    return jsonOk({ ok: true, version: '2.0.0-tbe' });
}

logExt('Whisper Captions JSX v2.0 (text-based editing) carregado.');
'OK';
