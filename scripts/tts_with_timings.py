#!/usr/bin/env python3
"""
Synthesizes Edge-TTS neural voiceover + exact millisecond WordBoundary timestamps.
Outputs:
  - remotion/public/media/voiceover.mp3
  - remotion/public/media/audio_meta.json
"""

import asyncio
import base64
import json
import os
import pathlib
import subprocess
import sys

import edge_tts

MEDIA_DIR = pathlib.Path("remotion/public/media")
MEDIA_DIR.mkdir(parents=True, exist_ok=True)


def clamp_duration(raw_sec) -> int:
    try:
        n = int(float(raw_sec))
    except Exception:
        return 30
    if n <= 17:
        return 15
    if n <= 24:
        return 20
    return 30


def probe_duration(path: pathlib.Path, fallback: float = 15.0) -> float:
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            capture_output=True,
            text=True,
        )
        v = float(res.stdout.strip())
        if v > 0.5:
            return v
    except Exception:
        pass
    return fallback


async def main() -> None:
    payload = json.loads(base64.b64decode(os.environ["RENDER_PAYLOAD_B64"]).decode("utf-8"))
    max_duration = clamp_duration(payload.get("duration_seconds", 30))
    voice = str(payload.get("voice") or "en-US-AndrewNeural")
    storyboard = payload.get("storyboard") or {}
    scenes = storyboard.get("scenes") or []

    narration_parts = [str(s.get("narration") or "").strip() for s in scenes if str(s.get("narration") or "").strip()]
    full_text = " ".join(narration_parts).strip()
    if not full_text:
        full_text = str(payload.get("title") or "Verified 2026 insights.").strip()

    audio_path = MEDIA_DIR / "voiceover.mp3"
    words = []

    comm = edge_tts.Communicate(full_text, voice=voice, boundary="WordBoundary")
    with open(audio_path, "wb") as audio_fh:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                audio_fh.write(chunk["data"])
            elif ctype == "WordBoundary":
                offset_sec = float(chunk.get("offset", 0)) / 10_000_000.0
                dur_sec = float(chunk.get("duration", 0)) / 10_000_000.0
                txt = str(chunk.get("text") or "").strip()
                if txt and offset_sec < max_duration:
                    words.append({
                        "word": txt,
                        "startSec": round(offset_sec, 3),
                        "endSec": round(min(float(max_duration), offset_sec + max(0.08, dur_sec)), 3),
                    })

    actual_dur = probe_duration(audio_path, fallback=15.0)
    final_dur = round(min(float(max_duration), max(6.0, actual_dur + 0.8)), 2)

    # Fallback approximate word timings if edge-tts did not emit WordBoundary events
    if not words:
        tokens = full_text.split()
        step = actual_dur / max(1, len(tokens))
        for idx, tok in enumerate(tokens):
            s = idx * step
            e = min(final_dur, (idx + 1) * step)
            if s < final_dur:
                words.append({"word": tok, "startSec": round(s, 3), "endSec": round(e, 3)})

    meta = {
        "durationSec": final_dur,
        "audioDurationSec": round(actual_dur, 2),
        "maxDurationSec": max_duration,
        "wordCount": len(words),
        "words": words,
    }
    (MEDIA_DIR / "audio_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[tts] voice={voice} audio={actual_dur:.2f}s final={final_dur:.2f}s words={len(words)}")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        print(f"[tts] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
