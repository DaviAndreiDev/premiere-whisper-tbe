#!/usr/bin/env python3
"""whisper_transcribe.py — faster-whisper CLI com controle de tamanho das legendas."""

import argparse
import os
import re
import sys
import time


def get_cache_dir():
    hf_home = os.environ.get(
        "HF_HOME", os.path.join(os.path.expanduser("~"), ".cache", "huggingface")
    )
    hub_dir = os.path.join(hf_home, "hub")
    return hub_dir if os.path.isdir(hub_dir) else hf_home


def list_cached_models():
    cache_dir = get_cache_dir()
    models = []
    if not os.path.isdir(cache_dir):
        return models
    for entry in os.listdir(cache_dir):
        el = entry.lower()
        if "faster-whisper" in el or ("whisper" in el and "openai" not in el):
            models.append(entry.replace("models--", "").replace("--", "/"))
        if "openai--whisper" in el:
            clean = entry.replace("models--openai--", "openai/")
            if clean not in models:
                models.append(clean)
    return models


def resolve_model_name(model_name):
    model_map = {
        "large-v3-turbo": "turbo",
        "turbo": "turbo",
        "large-v3": "large-v3",
        "large-v2": "large-v2",
        "medium": "medium",
        "medium.en": "medium.en",
        "small": "small",
        "small.en": "small.en",
        "base": "base",
        "base.en": "base.en",
        "tiny": "tiny",
        "tiny.en": "tiny.en",
        "distil-large-v2": "Systran/faster-whisper-distil-large-v2",
        "distil-large-v3": "Systran/faster-whisper-distil-large-v3",
    }
    return model_map.get(model_name, model_name)


def find_audio_speech_start(audio_path, max_scan_sec=5.0):
    """Detecta o exato timestamp de inicio da voz analisando a energia RMS do audio WAV."""
    if not audio_path or not os.path.exists(audio_path):
        return 0.0
    try:
        import wave
        import struct

        with wave.open(audio_path, "rb") as wf:
            nchannels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            framerate = wf.getframerate()
            if sampwidth != 2 or framerate <= 0 or nchannels <= 0:
                return 0.0
            nframes = min(wf.getnframes(), int(framerate * max_scan_sec))
            raw = wf.readframes(nframes)
            count = len(raw) // 2
            if count <= 0:
                return 0.0
            samples = struct.unpack(f"<{count}h", raw)

            chunk_size = int(framerate * 0.01) * nchannels
            threshold_rms = 250.0

            for i in range(0, len(samples) - chunk_size, chunk_size):
                chunk = samples[i : i + chunk_size]
                sq_sum = sum(s * s for s in chunk)
                rms = (sq_sum / len(chunk)) ** 0.5
                if rms > threshold_rms:
                    frame_index = i // nchannels
                    sec = frame_index / framerate
                    return max(0.0, sec - 0.02)
    except Exception as e:
        print(f"[WARN] Audio speech start detection: {e}", flush=True)
    return 0.0


def format_timestamp(seconds):
    if seconds < 0:
        seconds = 0
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    millis = int(round((seconds - int(seconds)) * 1000))
    if millis >= 1000:
        millis = 999
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


def progress(pct, msg=""):
    pct = max(0, min(100, int(pct)))
    print(f"PROGRESS={pct}|{msg}", flush=True)



def write_words_json(words, output_path, meta=None):
    """Salva palavras com timestamps (fonte de verdade p/ text-based editing)."""
    import json
    payload = {
        "version": 1,
        "words": [],
        "meta": meta or {},
    }
    for i, w in enumerate(words):
        t = str(w.get("word", "") or "").strip()
        if not t:
            continue
        item = {
            "id": "w%04d" % (i + 1),
            "text": t,
            "start": round(float(w.get("start", 0) or 0), 3),
            "end": round(float(w.get("end", 0) or 0), 3),
        }
        if "conf" in w and w["conf"] is not None:
            item["conf"] = round(float(w["conf"]), 3)
        payload["words"].append(item)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    return len(payload["words"])

def write_srt(segments, output_path):
    lines = []
    idx = 0
    for seg in segments:
        start = float(seg.get("start", 0) or 0)
        end = float(seg.get("end", 0) or 0)
        text = str(seg.get("text", "") or "").replace("\r", " ").replace("\n", " ").strip()
        if not text:
            continue
        if end <= start:
            end = start + 0.5
        idx += 1
        lines.append(str(idx))
        lines.append(f"{format_timestamp(start)} --> {format_timestamp(end)}")
        lines.append(text)
        lines.append("")

    body = "\r\n".join(lines)
    if not body.endswith("\r\n"):
        body += "\r\n"

    with open(output_path, "w", encoding="utf-8-sig", newline="") as f:
        f.write(body)
    return idx


# Pontuacao forte = bom ponto de corte
_STRONG_END = re.compile(r"[.!?…:;]$")
_SOFT_END = re.compile(r"[,，、]$")


def _word_text(w):
    if isinstance(w, dict):
        return str(w.get("word", w.get("text", "")) or "")
    return str(getattr(w, "word", "") or getattr(w, "text", "") or "")


def _word_start(w):
    if isinstance(w, dict):
        return float(w.get("start", 0) or 0)
    return float(getattr(w, "start", 0) or 0)


def _word_end(w):
    if isinstance(w, dict):
        return float(w.get("end", 0) or 0)
    return float(getattr(w, "end", 0) or 0)


def _word_conf(w):
    if isinstance(w, dict):
        prob = w.get("probability", w.get("conf", None))
    else:
        prob = getattr(w, "probability", getattr(w, "conf", None))
    if prob is None:
        return 1.0
    try:
        val = float(prob)
        return max(0.0, min(1.0, val))
    except (ValueError, TypeError):
        return 1.0


def collect_words(segments_result, audio_path=None):
    """Extrai lista de palavras com timestamps de segmentos faster-whisper."""
    words = []
    for seg in segments_result:
        seg_words = getattr(seg, "words", None) or []
        if seg_words:
            for w in seg_words:
                t = _word_text(w).strip()
                if not t:
                    continue
                words.append(
                    {
                        "word": t,
                        "start": _word_start(w),
                        "end": _word_end(w),
                        "conf": round(_word_conf(w), 3),
                    }
                )
        else:
            text = (seg.text or "").strip()
            if not text:
                continue
            parts = text.split()
            if not parts:
                continue
            dur = max(0.01, float(seg.end) - float(seg.start))
            step = dur / len(parts)
            for i, p in enumerate(parts):
                words.append(
                    {
                        "word": p,
                        "start": float(seg.start) + i * step,
                        "end": float(seg.start) + (i + 1) * step,
                        "conf": 1.0,
                    }
                )

    # Corrigi alinhamento do inicio do audio se Whisper travou primeira palavra em 0.000s
    if words and audio_path:
        speech_start = find_audio_speech_start(audio_path)
        if speech_start > 0.05 and words[0]["start"] < speech_start:
            print(f"[INFO] Corrigindo inicio do audio: Whisper={words[0]['start']:.3f}s -> RMS_Speech={speech_start:.3f}s", flush=True)
            dur = words[0]["end"] - words[0]["start"]
            words[0]["start"] = speech_start
            words[0]["end"] = speech_start + max(0.15, dur)

    # Post-process word boundaries:
    # 1. Se a lacuna entre palavras consecutivas for pequena (<= 160ms), conecta o fim ao inicio da proxima
    # 2. Adiciona 40ms de decaimento vocal natural no fim das palavras para nao cortar a cauda da voz
    for idx in range(len(words)):
        curr = words[idx]
        if idx < len(words) - 1:
            nxt = words[idx + 1]
            gap = nxt["start"] - curr["end"]
            if 0 <= gap <= 0.16:
                curr["end"] = nxt["start"]
            elif gap > 0.16:
                curr["end"] = min(curr["end"] + 0.04, nxt["start"])
            elif curr["end"] > nxt["start"]:
                curr["end"] = max(curr["start"] + 0.02, nxt["start"])
        else:
            curr["end"] = curr["end"] + 0.04

    return words


def join_words(word_list):
    """Junta palavras respeitando espacos (pt/en)."""
    out = ""
    for w in word_list:
        t = w["word"]
        if not out:
            out = t
        elif t.startswith("'") or t in {".", ",", "!", "?", ";", ":", "…", "%"}:
            out += t
        else:
            out += " " + t
    return re.sub(r"\s+", " ", out).strip()


def split_cues(words, max_chars=42, max_words=8, max_duration=4.0, min_duration=0.8, split_gap=0.6):
    """
    Agrupa palavras em cues de legenda.

    Regras (qualquer uma fecha o cue, preferindo pontuacao):
      - max_chars: caracteres do texto
      - max_words: numero de palavras
      - max_duration: segundos do cue
      - split_gap: silencio entre palavras fecha cue
    min_duration evita cues curtos demais (tenta empurrar ate o minimo se possivel).
    0 em max_* desativa aquele limite.
    """
    if not words:
        return []

    max_chars = int(max_chars or 0)
    max_words = int(max_words or 0)
    max_duration = float(max_duration or 0)
    min_duration = float(min_duration or 0)
    split_gap = float(split_gap or 0)

    cues = []
    buf = []

    def flush(force=False):
        nonlocal buf
        if not buf:
            return
        text = join_words(buf)
        start = buf[0]["start"]
        end = buf[-1]["end"]
        if end <= start:
            end = start + 0.4
        # se muito curto e nao force, nao flush (caller decide)
        if not force and min_duration > 0 and (end - start) < min_duration:
            return False
        cues.append({"start": start, "end": end, "text": text})
        buf = []
        return True

    for i, w in enumerate(words):
        if buf and split_gap > 0:
            gap = w["start"] - buf[-1]["end"]
            if gap >= split_gap:
                flush(force=True)

        buf.append(w)
        text = join_words(buf)
        n_words = len(buf)
        dur = buf[-1]["end"] - buf[0]["start"]
        ends_strong = bool(_STRONG_END.search(w["word"]))
        ends_soft = bool(_SOFT_END.search(w["word"]))

        over_chars = max_chars > 0 and len(text) >= max_chars
        over_words = max_words > 0 and n_words >= max_words
        over_dur = max_duration > 0 and dur >= max_duration

        # corte preferencial em pontuacao forte
        if ends_strong and (over_chars or over_words or over_dur or n_words >= 3):
            flush(force=True)
            continue

        # limites duros
        if over_chars or over_words or over_dur:
            # se estourou no meio, tenta cortar na ultima pontuacao suave
            if len(buf) > 1 and (over_chars or over_words):
                cut = -1
                for j in range(len(buf) - 1, 0, -1):
                    if _SOFT_END.search(buf[j]["word"]) or _STRONG_END.search(buf[j]["word"]):
                        cut = j
                        break
                if cut > 0:
                    keep = buf[cut + 1 :]
                    buf = buf[: cut + 1]
                    flush(force=True)
                    buf = keep
                    continue
            flush(force=True)
            continue

        # pontuacao forte com cue razoavel
        if ends_strong and n_words >= 2 and (min_duration <= 0 or dur >= min_duration * 0.7):
            flush(force=True)

    flush(force=True)

    # merge cues curtos demais no seguinte
    if min_duration > 0 and len(cues) > 1:
        merged = []
        i = 0
        while i < len(cues):
            c = cues[i]
            while (
                i + 1 < len(cues)
                and (c["end"] - c["start"]) < min_duration
                and (max_chars <= 0 or len(c["text"]) + 1 + len(cues[i + 1]["text"]) <= max_chars + 12)
                and (max_words <= 0 or len(c["text"].split()) + len(cues[i + 1]["text"].split()) <= max_words + 3)
            ):
                n = cues[i + 1]
                c = {
                    "start": c["start"],
                    "end": n["end"],
                    "text": (c["text"] + " " + n["text"]).strip(),
                }
                i += 1
            merged.append(c)
            i += 1
        cues = merged

    return cues


def transcribe(
    audio_path,
    model_name,
    language,
    output_dir,
    device="auto",
    compute_type="auto",
    max_chars=42,
    max_words=8,
    max_duration=4.0,
    min_duration=0.8,
    split_gap=0.6,
):
    from faster_whisper import WhisperModel

    progress(5, "Carregando modelo")
    print(f"[INFO] Carregando modelo: {model_name}", flush=True)

    if device == "auto":
        try:
            import torch

            device = "cuda" if torch.cuda.is_available() else "cpu"
        except ImportError:
            device = "cpu"

    if compute_type == "auto":
        compute_type = "float16" if device == "cuda" else "int8"

    print(f"[INFO] Device: {device}, Compute: {compute_type}", flush=True)
    full_model_name = resolve_model_name(model_name)

    try:
        w_old = os.path.join(output_dir, "whisper_words.json")
        if os.path.exists(w_old):
            os.remove(w_old)
        s_old = os.path.join(output_dir, "whisper_captions.srt")
        if os.path.exists(s_old):
            os.remove(s_old)
    except Exception:
        pass

    progress(10, f"Load {full_model_name}")
    t0 = time.time()
    try:
        model = WhisperModel(
            full_model_name, device=device, compute_type=compute_type, download_root=None
        )
    except Exception as eModel:
        print(f"[WARN] Falha ao carregar modelo '{full_model_name}': {eModel}. Tentando fallback...", flush=True)
        fallback_name = "large-v3" if ("turbo" in str(full_model_name) or "large" in str(full_model_name)) else "small"
        model = WhisperModel(
            fallback_name, device=device, compute_type=compute_type, download_root=None
        )
    print(f"[INFO] Modelo carregado em {time.time() - t0:.1f}s", flush=True)

    lang = None if language == "auto" else language
    print(f"[INFO] Idioma: {lang or 'auto-detect'}", flush=True)
    print(
        f"[INFO] Limites: chars={max_chars} words={max_words} "
        f"max_dur={max_duration}s min_dur={min_duration}s gap={split_gap}s",
        flush=True,
    )
    print(f"[INFO] Transcrevendo: {audio_path}", flush=True)
    progress(20, "Transcrevendo")

    t1 = time.time()
    segments_result, info = model.transcribe(
        audio_path,
        language=lang,
        beam_size=5,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters=dict(min_silence_duration_ms=100, speech_pad_ms=30),
    )

    duration = 0.0
    try:
        duration = float(getattr(info, "duration", 0) or 0)
    except Exception:
        duration = 0.0

    raw_segments = []
    last_pct = 20
    for seg in segments_result:
        raw_segments.append(seg)
        if duration > 0:
            pct = 20 + int(55 * min(1.0, float(seg.end) / duration))
        else:
            pct = min(75, last_pct + 1)
        if pct > last_pct:
            last_pct = pct
            progress(pct, f"ASR @ {seg.end:.1f}s")

    if not raw_segments:
        print("[INFO] VAD vazio — retry sem VAD", flush=True)
        progress(25, "Retry sem VAD")
        segments_result2, info2 = model.transcribe(
            audio_path,
            language=lang,
            beam_size=5,
            word_timestamps=True,
            vad_filter=False,
        )
        info = info2 or info
        try:
            duration = float(getattr(info, "duration", 0) or 0)
        except Exception:
            pass
        for seg in segments_result2:
            raw_segments.append(seg)

    print(f"[INFO] ASR em {time.time() - t1:.1f}s | segs_brutos={len(raw_segments)}", flush=True)
    if not raw_segments:
        print("[ERRO] Nenhum segmento detectado!", flush=True)
        progress(0, "Sem segmentos")
        return None

    progress(80, "Montando legendas")
    words = collect_words(raw_segments, audio_path=audio_path)
    print(f"[INFO] Palavras com timestamp: {len(words)}", flush=True)

    segments = split_cues(
        words,
        max_chars=max_chars,
        max_words=max_words,
        max_duration=max_duration,
        min_duration=min_duration,
        split_gap=split_gap,
    )
    print(f"[INFO] Cues finais: {len(segments)}", flush=True)

    detected = getattr(info, "language", lang or "??")
    print(f"[INFO] Idioma detectado: {detected}", flush=True)

    progress(88, "Escrevendo words JSON")
    words_path = os.path.join(output_dir, "whisper_words.json")
    n_words = write_words_json(
        words,
        words_path,
        meta={
            "audio_path": audio_path,
            "model": model_name,
            "language": str(detected),
            "duration": duration,
        },
    )
    print(f"[INFO] Words JSON: {words_path} ({n_words} palavras)", flush=True)
    print(f"WORDS_JSON={words_path}", flush=True)
    print(f"WORDS={n_words}", flush=True)

    progress(92, "Escrevendo SRT")
    srt_path = os.path.join(output_dir, "whisper_captions.srt")
    cue_count = write_srt(segments, srt_path)

    print(f"[INFO] SRT salvo: {srt_path}", flush=True)
    print(f"[INFO] Legendas: {cue_count}", flush=True)
    print(f"SRT_PATH={srt_path}", flush=True)
    print(f"CUES={cue_count}", flush=True)
    progress(100, "OK")
    return srt_path


def main():
    parser = argparse.ArgumentParser(description="Transcrever com faster-whisper local")
    parser.add_argument("audio_path", nargs="?", default=None)
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", default="auto")
    parser.add_argument("--output_dir", default=None)
    parser.add_argument("--device", default="auto")
    parser.add_argument("--compute_type", default="auto")
    # Controle de legendas (0 = desliga limite)
    parser.add_argument("--max_chars", type=int, default=42, help="Max caracteres por cue (0=off)")
    parser.add_argument("--max_words", type=int, default=8, help="Max palavras por cue (0=off)")
    parser.add_argument("--max_duration", type=float, default=4.0, help="Max segundos por cue (0=off)")
    parser.add_argument("--min_duration", type=float, default=0.8, help="Min segundos por cue")
    parser.add_argument("--split_gap", type=float, default=0.6, help="Silencio (s) que forca corte")
    parser.add_argument("--list-models", action="store_true")
    args = parser.parse_args()

    if args.list_models:
        models = list_cached_models()
        print("Modelos no cache:" if models else "Nenhum modelo no cache.")
        for m in sorted(models):
            print(f"  - {m}")
        return

    if not args.audio_path:
        parser.print_help()
        sys.exit(1)

    if not os.path.isfile(args.audio_path):
        print(f"[ERRO] Arquivo nao encontrado: {args.audio_path}", flush=True)
        sys.exit(1)

    size_mb = os.path.getsize(args.audio_path) / 1024 / 1024
    print(f"[INFO] Arquivo: {args.audio_path} ({size_mb:.1f} MB)", flush=True)
    progress(2, "Iniciando")

    output_dir = args.output_dir or os.path.dirname(args.audio_path) or "."
    os.makedirs(output_dir, exist_ok=True)

    srt_path = transcribe(
        audio_path=args.audio_path,
        model_name=args.model,
        language=args.language,
        output_dir=output_dir,
        device=args.device,
        compute_type=args.compute_type,
        max_chars=args.max_chars,
        max_words=args.max_words,
        max_duration=args.max_duration,
        min_duration=args.min_duration,
        split_gap=args.split_gap,
    )

    if srt_path and os.path.exists(srt_path):
        print(f"[OK] Transcricao concluida: {srt_path}", flush=True)
    else:
        print("[ERRO] Falha na transcricao", flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
