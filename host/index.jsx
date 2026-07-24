// ExtendScript para Premiere Pro — Whisper Captions
// ECMASCRIPT 3 COMPATIVEL — sem ?., sem let/const, sem template literals, sem arrow functions

// ============================================================
// CONFIGURACAO
// ============================================================

var CONFIG = {
    pythonExe: 'C:\\Users\\PC TRABALHO\\AppData\\Local\\Python\\pythoncore-3.14-64\\python.exe',
    scriptPath: 'C:\\AutoCaptions\\whisper_transcribe.py',
    tempDir: Folder.temp ? String(Folder.temp.fsName) : 'C:\\Windows\\Temp',
    cacheDir: 'C:\\Users\\PC TRABALHO\\.cache\\huggingface\\hub'
};

// Armazena o caminho do ultimo SRT gerado
var g_ultimoSrtPath = '';
var g_ultimoAudioPath = '';

// ============================================================
// UTILITARIOS
// ============================================================

function logExt(msg) {
    $.writeln('[Whisper] ' + msg);
}

function jsonOk(obj) {
    return JSON.stringify(obj);
}

function jsonErr(msg) {
    return JSON.stringify({ error: String(msg || 'Erro desconhecido') });
}

function pathJoin(base, name) {
    var b = String(base || '').replace(/\\+$/, '');
    return b + '\\' + name;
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
        try { videoTracks = seq.videoTracks.numTracks; } catch (e) {}

        var hasClips = false;
        try {
            if (videoTracks > 0) {
                var vt = seq.videoTracks[0];
                hasClips = vt.clips && vt.clips.numItems > 0;
            }
        } catch (e) {}

        return jsonOk({
            name: seq.name,
            frameSize: frameInfo,
            videoTracks: videoTracks,
            hasClips: hasClips
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ============================================================
// VERIFICAR DEPENDENCIAS
// ============================================================

function verificarDependenciasExt() {
    try {
        var pythonExe = String(CONFIG.pythonExe || '');
        var pythonFile = new File(pythonExe);
        var pythonFound = pythonFile.exists;

        var pythonVersion = '';
        if (pythonFound) {
            try {
                var cmd = 'cmd.exe /c ""' + pythonExe + '" --version"';
                pythonVersion = system.callSystem(cmd).replace(/[\r\n]+/g, '').trim();
            } catch (e) {}
        }

        var scriptFile = new File(CONFIG.scriptPath);
        var scriptFound = scriptFile.exists;

        // Lista modelos no cache
        var models = [];
        try {
            var cacheDir = new Folder(CONFIG.cacheDir);
            if (cacheDir.exists) {
                var entries = cacheDir.getFiles();
                var i;
                for (i = 0; i < entries.length; i++) {
                    var name = String(entries[i].name || '');
                    if (name.indexOf('whisper') >= 0 || name.indexOf('faster-whisper') >= 0) {
                        // Extrai nome limpo: models--org--repo -> org/repo
                        var clean = name.replace(/^models--/, '').replace(/--/g, '/');
                        models.push(clean);
                    }
                }
            }
        } catch (e) {}

        return jsonOk({
            pythonFound: pythonFound,
            pythonPath: pythonExe,
            pythonVersion: pythonVersion,
            scriptFound: scriptFound,
            scriptPath: CONFIG.scriptPath,
            models: models,
            ready: pythonFound && scriptFound && models.length > 0
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ============================================================
// EXPORTAR AUDIO DA SEQUENCE
// ============================================================
// Fluxo:
//   1) Tenta Sequence.exportAsMediaDirect com preset WAV
//   2) Fallback: exporta como video (mp4/mov) — Python extrai audio
//   3) Se falhar, tenta exportar como .wav usando QE

function exportarAudioExt(model, language) {
    try {
        var proj = app.project;
        if (!proj) return jsonErr('Nenhum projeto aberto');

        var seq = proj.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequencia ativa');

        // Define caminhos
        var outDir = String(CONFIG.tempDir || 'C:\\Windows\\Temp');
        var ts = String(new Date().getTime());
        var wavPath = outDir + '\\premiere_audio_' + ts + '.wav';
        var mp4Path = outDir + '\\premiere_audio_' + ts + '.mp4';
        var presetPath = getPresetPath();

        var exported = false;
        var audioPath = '';
        var method = '';

        // ---- Metodo 1: exportAsMediaDirect com preset WAV ----
        try {
            if (presetPath) {
                logExt('Tentando exportAsMediaDirect (WAV)...');
                logExt('  output: ' + wavPath);
                logExt('  preset: ' + presetPath);
                seq.exportAsMediaDirect(wavPath, presetPath, 1);
                var f = new File(wavPath);
                // Aguarda um pouco para terminar a exportacao
                var waited = 0;
                while (waited < 30 && !f.exists) {
                    $.sleep(1000);
                    waited++;
                }
                if (f.exists && f.length > 0) {
                    audioPath = f.fsName;
                    exported = true;
                    method = 'exportAsMediaDirect_wav';
                    logExt('Export WAV OK: ' + audioPath + ' (' + f.length + ' bytes)');
                }
            }
        } catch (eWav) {
            logExt('exportAsMediaDirect WAV falhou: ' + (eWav.message || eWav));
        }

        // ---- Metodo 2: exportAsMediaDirect sem preset (fallback video) ----
        if (!exported) {
            try {
                logExt('Tentando exportAsMediaDirect (video)...');
                logExt('  output: ' + mp4Path);
                seq.exportAsMediaDirect(mp4Path, '', 1);
                var f2 = new File(mp4Path);
                var waited2 = 0;
                while (waited2 < 60 && !f2.exists) {
                    $.sleep(1000);
                    waited2++;
                }
                if (f2.exists && f2.length > 0) {
                    audioPath = f2.fsName;
                    exported = true;
                    method = 'exportAsMediaDirect_mp4';
                    logExt('Export MP4 OK: ' + audioPath + ' (' + f2.length + ' bytes)');
                }
            } catch (eMp4) {
                logExt('exportAsMediaDirect MP4 falhou: ' + (eMp4.message || eMp4));
            }
        }

        // ---- Metodo 3: QE ----
        if (!exported) {
            try {
                logExt('Tentando QE export...');
                app.enableQE();
                var qeSeq = qe.project.getActiveSequence();
                if (qeSeq) {
                    qeSeq.exportAsMediaDirect(wavPath, presetPath || '', 1);
                    var f3 = new File(wavPath);
                    var waited3 = 0;
                    while (waited3 < 30 && !f3.exists) {
                        $.sleep(1000);
                        waited3++;
                    }
                    if (f3.exists && f3.length > 0) {
                        audioPath = f3.fsName;
                        exported = true;
                        method = 'QE_exportAsMediaDirect';
                        logExt('QE export OK: ' + audioPath);
                    }
                }
            } catch (eQe) {
                logExt('QE export falhou: ' + (eQe.message || eQe));
            }
        }

        if (!exported || !audioPath) {
            return jsonErr(
                'Nao foi possivel exportar o audio da sequencia. ' +
                'Tente exportar manualmente como WAV/MOV e usar o script Python diretamente:\n' +
                'python ' + CONFIG.scriptPath + ' <arquivo> --model ' + model + ' --language ' + language
            );
        }

        g_ultimoAudioPath = audioPath;

        // ---- Executa transcricao Python ----
        logExt('Iniciando transcricao Python...');
        logExt('  audio: ' + audioPath);
        logExt('  model: ' + model);
        logExt('  language: ' + language);

        var srtDir = outDir;
        var result = executarPythonTranscricao(audioPath, model, language, srtDir);

        if (!result.success) {
            return jsonErr(result.error || 'Falha na transcricao');
        }

        g_ultimoSrtPath = result.srtPath;
        logExt('SRT gerado: ' + result.srtPath + ' (' + (result.cues || 0) + ' legendas)');

        return jsonOk({
            success: true,
            audioPath: audioPath,
            srtPath: result.srtPath,
            cues: result.cues || 0,
            method: method,
            pythonOutput: result.output || ''
        });
    } catch (e) {
        return jsonErr(e.message || String(e));
    }
}

// ============================================================
// EXECUTAR PYTHON
// ============================================================

function executarPythonTranscricao(audioPath, model, language, outputDir) {
    try {
        var pythonExe = CONFIG.pythonExe;
        var scriptPath = CONFIG.scriptPath;

        var pf = new File(pythonExe);
        if (!pf.exists) {
            return { success: false, error: 'Python nao encontrado em: ' + pythonExe };
        }

        var sf = new File(scriptPath);
        if (!sf.exists) {
            return { success: false, error: 'Script de transcricao nao encontrado em: ' + scriptPath };
        }

        var cmdArgs = [
            '"' + pythonExe + '"',
            '"' + scriptPath + '"',
            '"' + audioPath + '"',
            '--model', model,
            '--language', language,
            '--output_dir', '"' + outputDir + '"'
        ];

        var cmd = 'cmd.exe /c ' + cmdArgs.join(' ');
        logExt('Comando: ' + cmd);

        var output = '';
        try {
            // system.callSystem bloqueia ate terminar — timeout no CEP e controlado pelo JS
            output = system.callSystem(cmd);
            logExt('Python output length: ' + output.length);
            if (output.length > 0 && output.length <= 300) {
                logExt('Python output: ' + output.replace(/[\r\n]+/g, ' | '));
            }
        } catch (eCall) {
            return { success: false, error: 'Erro ao chamar Python: ' + (eCall.message || eCall), output: output };
        }

        // Determina o caminho do SRT
        var srtPath = (String(outputDir || CONFIG.tempDir).replace(/\\+$/, '')) +
            '\\' + (new File(audioPath)).name.replace(/\.[^.]+$/, '') + '.srt';

        // Tenta detectar o path do SRT do output do Python
        var lines = output.split(/[\r\n]+/);
        var i;
        for (i = 0; i < lines.length; i++) {
            var line = lines[i];
            if (line.toLowerCase().indexOf('.srt') >= 0) {
                // Extrai path
                var m = line.match(/([A-Za-z]:\\[^\r\n]+\.srt)/);
                if (m) {
                    srtPath = m[1].trim();
                    break;
                }
            }
        }

        var srtFile = new File(srtPath);
        if (!srtFile.exists) {
            // Tenta caminho alternativo
            var altPath = String(audioPath || '').replace(/\.[^.]+$/, '') + '.srt';
            srtFile = new File(altPath);
            if (srtFile.exists) {
                srtPath = altPath;
            } else {
                return {
                    success: false,
                    error: 'SRT nao encontrado. Output Python: ' + output.substring(0, 500),
                    output: output
                };
            }
        }

        // Conta legendas no SRT
        var cues = 0;
        try {
            srtFile.open('r');
            var srtContent = srtFile.read() || '';
            srtFile.close();
            var srtLines = srtContent.split(/\r?\n/);
            var j;
            for (j = 0; j < srtLines.length; j++) {
                if (srtLines[j].indexOf('-->') >= 0) cues++;
            }
        } catch (eCount) {}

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
// IMPORTAR SRT GERADO COMO CAPTION TRACK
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

// ============================================================
// IMPORTAR LEGENDAS (SRT -> Caption Track)
// ============================================================

function importarLegendasExt(srtPath) {
    try {
        var proj = app.project;
        if (!proj) return jsonErr('Nenhum projeto aberto');

        var seq = proj.activeSequence;
        if (!seq) return jsonErr('Nenhuma sequence ativa. Selecione uma sequence.');

        var pathNorm = String(srtPath || '').replace(/\//g, '\\');
        var f = new File(pathNorm);
        if (!f.exists) {
            return jsonErr('SRT nao encontrado: ' + pathNorm);
        }

        // Conta cues no disco
        var cuesOnDisk = countSrtCuesExt(f);

        logExt('Importando SRT: ' + f.fsName + ' cues=' + cuesOnDisk + ' size=' + f.length);

        // Bin para o SRT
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

        // Importa o SRT no projeto
        try {
            proj.importFiles([f.fsName], true, targetBin, false);
        } catch (eImp) {
            return jsonErr('Falha ao importar SRT: ' + (eImp.message || String(eImp)));
        }

        // Encontra o ProjectItem do SRT
        var srtItem = findProjectItemByPathExt(f.fsName);
        if (!srtItem) {
            srtItem = findProjectItemByNameExt(f.name || f.displayName);
        }
        if (!srtItem) {
            return jsonErr('SRT importado mas nao localizado no projeto. Arraste o SRT manualmente para a timeline.');
        }

        // Tenta criar caption track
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
                if (fmt !== null) {
                    ok = seq.createCaptionTrack(srtItem, 0, fmt);
                } else {
                    ok = seq.createCaptionTrack(srtItem, 0);
                }
                ok = (ok !== false);
                modo = 'createCaptionTrack';
            }
        } catch (eCap) {
            logExt('createCaptionTrack erro: ' + (eCap.message || eCap));
            ok = false;
        }

        // Fallback 1: overwriteClip na track de video com o item de legenda
        if (!ok) {
            try {
                seq.overwriteClip(srtItem, 0, 0, 0);
                ok = true;
                modo = 'overwriteClip';
            } catch (eOw) {
                logExt('overwriteClip SRT: ' + (eOw.message || eOw));
            }
        }

        // Fallback 2: tenta criar uma track extra e inserir nela
        if (!ok) {
            try {
                var tracksNeeded = seq.videoTracks.numTracks + 1;
                ensureVideoTracksExt(seq, tracksNeeded);
                var vIdx = seq.videoTracks.numTracks - 1;
                seq.overwriteClip(srtItem, 0, vIdx, 0);
                ok = true;
                modo = 'videoTrack_fallback_V' + (vIdx + 1);
            } catch (eFb) {
                return jsonOk({
                    success: false,
                    imported: true,
                    path: f.fsName,
                    cuesOnDisk: cuesOnDisk,
                    modo: 'manual',
                    hint: 'SRT esta no bin Legendas. Arraste para a timeline para criar a track de legendas.',
                    error: eFb.message || String(eFb)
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

    var target = String(filePath).replace(/\//g, '\\').toLowerCase();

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
                    try { mp = item.getMediaPath(); } catch (e) { mp = ''; }
                    if (mp && String(mp).replace(/\//g, '\\').toLowerCase() === target) {
                        return item;
                    }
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
    } catch (eQe) {
        logExt('ensureVideoTracks QE falhou: ' + (eQe.message || String(eQe)));
    }

    return seq.videoTracks.numTracks;
}

// ============================================================
// OBTER CAMINHO DO PRESET WAV
// ============================================================

function getPresetPath() {
    try {
        // O preset .epr e embutido na extensao
        // O ExtendScript resolve caminhos relativos ao .jsx (host/)
        var presetRel = new File($.fileName);
        var presetDir = String(presetRel.parent ? presetRel.parent.fsName : '');
        // Volta uma pasta (host/ → raiz da extensao)
        var raizExt = presetDir.replace(/\\host$/, '');
        var presetPath = raizExt + '\\assets\\wav_preset.epr';
        var pf = new File(presetPath);

        if (pf.exists && pf.length > 0) {
            return pf.fsName;
        }

        // Fallback: tenta caminho absoluto via localizacao de instalacao
        var cepPath = Folder.userData + '/../Adobe/CEP/extensions/com.whisper.captions/assets/wav_preset.epr';
        cepPath = String(cepPath).replace(/\//g, '\\');
        pf = new File(cepPath);
        if (pf.exists) return pf.fsName;

        // Fallback 2: Program Files
        var sysPath = 'C:\\Program Files\\Common Files\\Adobe\\CEP\\extensions\\com.whisper.captions\\assets\\wav_preset.epr';
        pf = new File(sysPath);
        if (pf.exists) return pf.fsName;

        var sysX86Path = 'C:\\Program Files (x86)\\Common Files\\Adobe\\CEP\\extensions\\com.whisper.captions\\assets\\wav_preset.epr';
        pf = new File(sysX86Path);
        if (pf.exists) return pf.fsName;

        logExt('Preset WAV nao encontrado — usando export sem preset');
        return '';
    } catch (e) {
        logExt('Erro ao localizar preset: ' + (e.message || e));
        return '';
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

// ============================================================
// CONFIRMACAO
// ============================================================

logExt('Whisper Captions JSX carregado (ES3).');
logExt('Funcoes: verificarSequencia, verificarDependencias, exportarAudio, importarSrtTranscrito, getTimelineClipsExt');

'OK';
