#!/usr/bin/env python3
"""Detecta silêncios por amplitude (RMS / VU), não por gaps do Whisper.

Uso:
  python detect_silences.py audio.wav --min_duration 0.4 --threshold_db -40
"""

from __future__ import annotations

import argparse
import json
import os
import struct
import sys
import wave


def progress(pct: int, msg: str = "") -> None:
    print(f"PROGRESS={max(0, min(100, int(pct)))}|{msg}", flush=True)


def read_wav_mono(path: str):
    """Lê WAV PCM 16-bit (mono ou multi) → (samples float32 -1..1, sr)."""
    with wave.open(path, "rb") as wf:
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)

    if sw != 2:
        raise ValueError(f"Só PCM 16-bit suportado (sampwidth={sw}). Exporte WAV 16-bit.")

    count = len(raw) // 2
    samples = struct.unpack("<" + "h" * count, raw)
    import array

    # mono: média dos canais
    if nch == 1:
        mono = [s / 32768.0 for s in samples]
    else:
        mono = []
        for i in range(0, count, nch):
            acc = 0.0
            for c in range(nch):
                acc += samples[i + c]
            mono.append((acc / nch) / 32768.0)

    return mono, sr


def rms_frames(samples, sr: int, frame_ms: float = 30.0, hop_ms: float = 10.0):
    """Retorna lista de (time_sec, rms, db)."""
    frame = max(1, int(sr * frame_ms / 1000.0))
    hop = max(1, int(sr * hop_ms / 1000.0))
    n = len(samples)
    out = []
    i = 0
    eps = 1e-12
    while i + frame <= n:
        chunk = samples[i : i + frame]
        # RMS
        acc = 0.0
        for x in chunk:
            acc += x * x
        rms = (acc / frame) ** 0.5
        db = 20.0 * __import__("math").log10(rms + eps)
        t = i / float(sr)
        out.append((t, rms, db))
        i += hop
    return out, frame / float(sr), hop / float(sr)


def detect_silences(
    samples,
    sr: int,
    min_duration: float = 0.4,
    threshold_db: float = -40.0,
    frame_ms: float = 30.0,
    hop_ms: float = 10.0,
    pad_sec: float = 0.02,
    merge_gap: float = 0.08,
):
    """
    Silêncio = trecho contínuo com RMS < threshold_db por >= min_duration.
    pad_sec encolhe um pouco as bordas (evita comer consoante).
    merge_gap une silêncios quase contíguos.
    """
    frames, _, _ = rms_frames(samples, sr, frame_ms, hop_ms)
    if not frames:
        return []

    # auto threshold opcional: se threshold muito baixo vs ruído, usa percentil
    dbs = [f[2] for f in frames]
    # regiões quietas candidatas
    is_sil = [db < threshold_db for _, _, db in frames]

    regions = []
    start_i = None
    for i, flag in enumerate(is_sil):
        if flag and start_i is None:
            start_i = i
        elif not flag and start_i is not None:
            regions.append((start_i, i - 1))
            start_i = None
    if start_i is not None:
        regions.append((start_i, len(is_sil) - 1))

    silences = []
    for a, b in regions:
        t0 = frames[a][0]
        t1 = frames[b][0] + (frame_ms / 1000.0)
        # padding interno (não come borda da fala)
        t0p = t0 + pad_sec
        t1p = t1 - pad_sec
        if t1p - t0p < min_duration:
            continue
        silences.append({"start": round(t0p, 3), "end": round(t1p, 3)})

    # merge
    if not silences:
        return []
    merged = [silences[0]]
    for s in silences[1:]:
        last = merged[-1]
        if s["start"] <= last["end"] + merge_gap:
            last["end"] = max(last["end"], s["end"])
        else:
            merged.append(s)

    out = []
    for i, s in enumerate(merged):
        dur = s["end"] - s["start"]
        if dur < min_duration:
            continue
        out.append(
            {
                "id": "sil_vu_%04d" % (i + 1),
                "start": round(s["start"], 3),
                "end": round(s["end"], 3),
                "duration": round(dur, 3),
                "source": "vu_rms",
            }
        )
    return out


def main():
    ap = argparse.ArgumentParser(description="Detectar silêncios por RMS/VU")
    ap.add_argument("audio_path")
    ap.add_argument("--output", default=None, help="JSON de saída")
    ap.add_argument("--min_duration", type=float, default=0.4)
    ap.add_argument("--threshold_db", type=float, default=-40.0, help="dBFS; mais alto = mais sensível")
    ap.add_argument("--frame_ms", type=float, default=30.0)
    ap.add_argument("--hop_ms", type=float, default=10.0)
    ap.add_argument("--pad_ms", type=float, default=20.0)
    args = ap.parse_args()

    path = args.audio_path
    if not os.path.isfile(path):
        print(f"[ERRO] Arquivo nao encontrado: {path}", flush=True)
        sys.exit(1)

    progress(5, "Lendo WAV")
    print(f"[INFO] Analisando VU/RMS: {path}", flush=True)
    try:
        samples, sr = read_wav_mono(path)
    except Exception as e:
        print(f"[ERRO] {e}", flush=True)
        sys.exit(1)

    dur = len(samples) / float(sr) if sr else 0
    print(f"[INFO] sr={sr} dur={dur:.2f}s samples={len(samples)}", flush=True)
    progress(30, "RMS frames")

    silences = detect_silences(
        samples,
        sr,
        min_duration=args.min_duration,
        threshold_db=args.threshold_db,
        frame_ms=args.frame_ms,
        hop_ms=args.hop_ms,
        pad_sec=args.pad_ms / 1000.0,
    )
    progress(90, "Escrevendo JSON")

    out_path = args.output or os.path.join(
        os.path.dirname(path) or ".", "whisper_silences.json"
    )
    payload = {
        "version": 1,
        "source": "vu_rms",
        "audio_path": path,
        "sample_rate": sr,
        "duration": round(dur, 3),
        "min_duration": args.min_duration,
        "threshold_db": args.threshold_db,
        "count": len(silences),
        "silences": silences,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    print(f"[INFO] Silencios: {len(silences)}", flush=True)
    print(f"SILENCES_JSON={out_path}", flush=True)
    print(f"SILENCES={len(silences)}", flush=True)
    progress(100, "OK")
    print(f"[OK] {out_path}", flush=True)


if __name__ == "__main__":
    main()
