#!/usr/bin/env python3
"""
Synthesizes studio-grade per-scene Edge-TTS voiceover with:
- Exact millisecond startSec/endSec for EVERY scene (1:1 visual sync!)
- Clean sentence endings so words never collide across scenes
- WordBoundary token merging (fixes orphaned '+', '%', '/', punctuation splits like '+ countries with')
- Zero-cost procedural stereo ambient BGM pad + subtle scene-transition whoosh SFX
- Broadcast-standard loudness normalization (-16 LUFS)

Outputs:
  - remotion/public/media/voiceover.mp3
  - remotion/public/media/audio_meta.json
"""

import asyncio
import base64
import json
import math
import os
import pathlib
import re
import struct
import subprocess
import sys
import wave

from dataclasses import dataclass

MEDIA_DIR = pathlib.Path("remotion/public/media")
WORK_DIR = pathlib.Path("/tmp/seo-tts")

PAUSE_BETWEEN_SCENES_SEC = 0.22
LEAD_IN_SEC = 0.14
TAIL_OUT_SEC = 0.65
SAMPLE_RATE = 44100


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


def ensure_sentence_punct(text: str) -> str:
    t = re.sub(r"\s+", " ", str(text or "")).strip()
    if not t:
        return ""
    if t[-1] not in ".?!。？！":
        t += "."
    return t


def probe_duration(path: pathlib.Path, fallback: float = 4.0) -> float:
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
        if v > 0.15:
            return v
    except Exception:
        pass
    return fallback


def merge_orphan_tokens(words: list) -> list:
    """Merge standalone symbols/punctuation ('+', '%', 's', ',', '.') back onto the preceding word."""
    merged = []
    attach_prefix_re = re.compile(r"^[+%,.;:!?\)\]]+$|^'(s|t|re|ve|ll|d|m)$")
    for item in words:
        tok = str(item.get("word") or "").strip()
        if not tok:
            continue
        if merged and (attach_prefix_re.match(tok) or tok in ("+", "%")):
            merged[-1]["word"] = merged[-1]["word"] + tok
            merged[-1]["endSec"] = max(merged[-1]["endSec"], item["endSec"])
            continue
        if merged and merged[-1]["word"].endswith(("$", "€", "£", "¥")):
            merged[-1]["word"] = merged[-1]["word"] + tok
            merged[-1]["endSec"] = max(merged[-1]["endSec"], item["endSec"])
            continue
        merged.append({
            "word": tok,
            "startSec": round(float(item["startSec"]), 3),
            "endSec": round(float(item["endSec"]), 3),
            "sceneIndex": item.get("sceneIndex", 0),
        })
    return merged


def detect_template(payload: dict) -> str:
    blob = f"{payload.get('style_profile','')} {payload.get('site_id','')} {payload.get('domain','')}".lower()
    if any(k in blob for k in ("game", "synthplay")):
        return "game-arcade"
    if any(k in blob for k in ("steel", "guoyu", "b2b", "industrial")):
        return "b2b-industrial"
    return "saas-dense"


def generate_ambient_bed(dest_wav: pathlib.Path, duration_sec: float, scene_cuts: list, template: str) -> None:
    """
    Pure-Python copyright-free studio ambient pad + gentle scene transition whoosh cues.
    Cost: $0. Zero external downloads.
    """
    total_samples = max(1, int(duration_sec * SAMPLE_RATE))

    if template == "game-arcade":
        chords = [(220.0, 261.63, 329.63, 440.0), (196.0, 246.94, 293.66, 392.0), (174.61, 220.0, 261.63, 349.23)]
        pulse_hz = 2.0
    elif template == "b2b-industrial":
        chords = [(146.83, 220.0, 261.63, 329.63), (130.81, 196.0, 246.94, 293.66), (110.0, 164.81, 220.0, 261.63)]
        pulse_hz = 0.5
    else:
        chords = [(130.81, 196.0, 246.94, 293.66), (174.61, 220.0, 261.63, 329.63), (146.83, 220.0, 261.63, 349.23)]
        pulse_hz = 1.0

    # Precompute deterministic subtle noise envelope for soft transition whooshes
    seed = 1337
    def next_noise():
        nonlocal seed
        seed = (1103515245 * seed + 12345) & 0x7FFFFFFF
        return (seed / 0x7FFFFFFF) * 2.0 - 1.0

    cut_times = [float(c) for c in scene_cuts if 0.3 < float(c) < duration_sec - 0.2]

    with wave.open(str(dest_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)

        frames = bytearray()
        chord_len = 6.0
        for i in range(total_samples):
            t = i / SAMPLE_RATE
            c_idx = int(t / chord_len) % len(chords)
            freqs = chords[c_idx]

            # Smooth fade-in/out master envelope
            fade = min(1.0, t / 0.55) * min(1.0, max(0.0, (duration_sec - t) / 1.1))
            mod = 0.88 + 0.12 * math.sin(2.0 * math.pi * pulse_hz * t)

            val_l = 0.0
            val_r = 0.0
            for j, f in enumerate(freqs):
                amp = 0.042 if j == 0 else 0.024
                s1 = math.sin(2.0 * math.pi * f * t + j * 0.4)
                s2 = math.sin(2.0 * math.pi * (f * 1.003) * t + j * 0.9)
                val_l += amp * s1
                val_r += amp * s2

            # Soft chime / whoosh accent on scene transitions
            sfx = 0.0
            for ct in cut_times:
                dt = t - (ct - 0.12)
                if 0.0 <= dt <= 0.32:
                    env = math.sin(math.pi * (dt / 0.32)) ** 2
                    sfx += 0.055 * env * math.sin(2.0 * math.pi * (280.0 + 420.0 * (dt / 0.32)) * dt)
                    sfx += 0.018 * env * next_noise()

            sl = max(-1.0, min(1.0, (val_l * mod * fade) + sfx))
            sr = max(-1.0, min(1.0, (val_r * mod * fade) + sfx))
            frames.extend(struct.pack("<hh", int(sl * 32767), int(sr * 32767)))

        wf.writeframes(frames)


VOICE_FALLBACKS_EN = [
    "en-US-AndrewNeural",
    "en-US-ChristopherNeural",
    "en-US-AriaNeural",
    "en-US-GuyNeural",
    "en-US-BrianNeural",
    "en-GB-RyanNeural",
    "en-US-JennyNeural",
]

VOICE_FALLBACKS_ZH = [
    "zh-CN-YunxiNeural",
    "zh-CN-XiaoxiaoNeural",
    "zh-CN-YunjianNeural",
]


def build_voice_candidates(requested_voice: str) -> list:
    req = str(requested_voice or "en-US-AndrewNeural").strip()
    pool = VOICE_FALLBACKS_ZH if req.lower().startswith("zh-") else VOICE_FALLBACKS_EN
    seen = set()
    out = []
    for v in [req, *pool]:
        if v and v not in seen:
            seen.add(v)
            out.append(v)
    return out


async def _synth_edge_once(text: str, voice: str, rate: str, out_mp3: pathlib.Path) -> tuple:
    words = []
    import edge_tts
    comm = edge_tts.Communicate(text, voice=voice, rate=rate, boundary="WordBoundary")
    with open(out_mp3, "wb") as fh:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                fh.write(chunk["data"])
            elif ctype == "WordBoundary":
                offset_sec = float(chunk.get("offset", 0)) / 10_000_000.0
                dur_sec = float(chunk.get("duration", 0)) / 10_000_000.0
                tok = str(chunk.get("text") or "").strip()
                if tok:
                    words.append({
                        "word": tok,
                        "startSec": offset_sec,
                        "endSec": offset_sec + max(0.08, dur_sec),
                    })
    if not out_mp3.exists() or out_mp3.stat().st_size < 800:
        raise RuntimeError(f"Edge-TTS produced empty audio for voice={voice}")
    dur = probe_duration(out_mp3, fallback=3.5)
    return dur, words


def _synth_gtts_fallback(text: str, lang_hint: str, out_mp3: pathlib.Path) -> tuple:
    from gtts import gTTS

    lang = "zh-CN" if str(lang_hint or "").lower().startswith("zh") else "en"
    tts = gTTS(text=text, lang=lang, slow=False, timeout=(4, 12))
    tts.save(str(out_mp3))
    if not out_mp3.exists() or out_mp3.stat().st_size < 500:
        raise RuntimeError("gTTS fallback produced empty audio")
    dur = probe_duration(out_mp3, fallback=3.5)
    return dur, []


@dataclass
class NarrationBudget:
    # Scoped to one render. A working voice can still narrate every scene.
    edge_failures_left: int = 4
    use_fallback: bool = False


async def synth_scene(text: str, voice: str, rate: str, out_mp3: pathlib.Path,
                      budget: NarrationBudget | None = None) -> tuple:
    """Retry the requested voice once, then try other voices within the job budget."""
    if budget is None:
        budget = NarrationBudget()
    candidates = build_voice_candidates(voice)
    if not budget.use_fallback:
        for attempt, cand in enumerate([candidates[0], *candidates]):
            if budget.edge_failures_left <= 0:
                break
            if attempt:
                await asyncio.sleep(1.2 if attempt == 1 else 0.4)
            try:
                dur, words = await asyncio.wait_for(
                    _synth_edge_once(text, cand, rate, out_mp3), timeout=18.0,
                )
                return dur, words, cand
            except Exception as exc:
                budget.edge_failures_left -= 1
                print(f"[tts] Edge-TTS failed ({type(exc).__name__}), "
                      f"remaining failure allowance={budget.edge_failures_left}", file=sys.stderr)
    # Keep the same fallback for the rest of the scenes. Report a failed
    # fallback rather than reusing a partial audio file from an earlier call.
    try:
        dur, words = _synth_gtts_fallback(text, voice, out_mp3)
    except Exception as exc:
        raise RuntimeError("Narration unavailable from both speech providers") from exc
    budget.use_fallback = True
    return dur, words, "gtts-fallback"


async def main() -> None:
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    narration_budget = NarrationBudget()
    payload = json.loads(base64.b64decode(os.environ["RENDER_PAYLOAD_B64"]).decode("utf-8"))
    max_duration = clamp_duration(payload.get("duration_seconds", 30))
    voice = str(payload.get("voice") or "en-US-AndrewNeural")
    template = detect_template(payload)
    storyboard = payload.get("storyboard") or {}
    raw_scenes = storyboard.get("scenes") or []

    if not raw_scenes:
        raw_scenes = [{"index": 1, "narration": str(payload.get("title") or "Verified 2026 insights.")}]

    # Synthesize each scene cleanly to guarantee exact 1:1 audio-to-visual sync
    scene_timings = []
    all_words = []
    scene_audio_files = []
    cursor = LEAD_IN_SEC
    active_voice = voice

    # Slight crisp tempo lift for Shorts/Reels energy
    tts_rate = "+8%" if max_duration <= 20 else "+5%"

    for idx, sc in enumerate(raw_scenes):
        txt = ensure_sentence_punct(sc.get("narration") or sc.get("caption") or "")
        if not txt:
            continue
        seg_path = WORK_DIR / f"seg_{idx}.mp3"
        seg_dur, seg_words, used_voice = await synth_scene(txt, active_voice, tts_rate, seg_path, narration_budget)
        if used_voice and used_voice != "gtts-fallback":
            active_voice = used_voice

        # Fallback word timing if Edge-TTS omitted WordBoundary or gTTS was used
        if not seg_words:
            toks = txt.split()
            step = seg_dur / max(1, len(toks))
            seg_words = [
                {"word": tok, "startSec": j * step, "endSec": (j + 1) * step}
                for j, tok in enumerate(toks)
            ]

        sc_start = cursor
        sc_end = sc_start + seg_dur
        scene_audio_files.append((seg_path, sc_start))

        for w in seg_words:
            all_words.append({
                "word": w["word"],
                "startSec": round(sc_start + w["startSec"], 3),
                "endSec": round(sc_start + w["endSec"], 3),
                "sceneIndex": idx,
            })

        scene_timings.append({
            "index": idx,
            "startSec": round(sc_start, 3),
            "endSec": round(sc_end + PAUSE_BETWEEN_SCENES_SEC * 0.65, 3),
            "durationSec": round(seg_dur + PAUSE_BETWEEN_SCENES_SEC * 0.65, 3),
        })
        cursor = sc_end + PAUSE_BETWEEN_SCENES_SEC

    if not scene_audio_files:
        raise RuntimeError("No narration audio generated.")

    raw_total_dur = cursor + TAIL_OUT_SEC
    final_dur = round(min(float(max_duration), max(6.0, raw_total_dur)), 2)

    # Clamp scene timings & words strictly within <=30s cap
    for s in scene_timings:
        s["startSec"] = round(min(final_dur - 0.5, s["startSec"]), 3)
        s["endSec"] = round(min(final_dur, s["endSec"]), 3)
        s["durationSec"] = round(max(0.5, s["endSec"] - s["startSec"]), 3)
    if scene_timings:
        scene_timings[0]["startSec"] = 0.0
        scene_timings[-1]["endSec"] = final_dur
        scene_timings[-1]["durationSec"] = round(final_dur - scene_timings[-1]["startSec"], 3)

    merged_words = [
        w for w in merge_orphan_tokens(all_words)
        if w["startSec"] < final_dur - 0.1
    ]
    for w in merged_words:
        w["endSec"] = round(min(final_dur, w["endSec"]), 3)

    # Build ambient studio bed + transition whooshes
    bed_wav = WORK_DIR / "ambient_bed.wav"
    cut_points = [s["startSec"] for s in scene_timings[1:]]
    generate_ambient_bed(bed_wav, final_dur, cut_points, template)

    # Mix all speech segments + ducked ambient bed (-16 LUFS master) via FFmpeg filter_complex
    inputs = ["-i", str(bed_wav)]
    filter_parts = ["[0:a]lowpass=f=1200,volume=0.46[bed]"]
    vo_labels = []
    for i, (seg_path, start_sec) in enumerate(scene_audio_files, start=1):
        inputs.extend(["-i", str(seg_path)])
        delay_ms = max(0, int(round(start_sec * 1000)))
        filter_parts.append(f"[{i}:a]adelay={delay_ms}|{delay_ms},volume=1.18[vo{i}]")
        vo_labels.append(f"[vo{i}]")

    if len(vo_labels) == 1:
        filter_parts.append(f"{vo_labels[0]}apad=whole_dur={final_dur:.2f}[vo_all]")
    else:
        filter_parts.append(
            f"{''.join(vo_labels)}amix=inputs={len(vo_labels)}:normalize=0:dropout_transition=0,apad=whole_dur={final_dur:.2f}[vo_all]"
        )

    filter_parts.append(
        "[vo_all][bed]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-16:TP=-1.5:LRA=11[out]"
    )

    out_mp3 = MEDIA_DIR / "voiceover.mp3"
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        *inputs,
        "-filter_complex", ";".join(filter_parts),
        "-map", "[out]",
        "-t", f"{final_dur:.2f}",
        "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000",
        str(out_mp3),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg audio mix failed: {res.stderr.strip()[:500]}")

    transcript_lines = [ensure_sentence_punct(sc.get("narration") or sc.get("caption") or "") for sc in raw_scenes]
    transcript_lines = [t for t in transcript_lines if t]
    full_transcript = " ".join(transcript_lines).strip()

    def _fmt_ts(sec: float, sep: str) -> str:
        ms = max(0, int(round(sec * 1000)))
        h, rem = divmod(ms, 3_600_000)
        m, rem = divmod(rem, 60_000)
        s, milli = divmod(rem, 1000)
        return f"{h:02d}:{m:02d}:{s:02d}{sep}{milli:03d}"

    def _build_cues(words: list, max_words: int = 7, max_chars: int = 46) -> list:
        cues = []
        buf = []
        for w in words:
            tok = str(w.get("word") or "").strip()
            if not tok:
                continue
            sc_idx = w.get("sceneIndex", 0)
            if buf:
                prev_sc = buf[-1].get("sceneIndex", 0)
                prev_tok = buf[-1].get("word", "")
                cand_len = len(" ".join([x["word"] for x in buf] + [tok]))
                should_break = (
                    sc_idx != prev_sc
                    or len(buf) >= max_words
                    or cand_len > max_chars
                    or re.search(r"[.?!;:]$", prev_tok) is not None
                )
                if should_break:
                    cues.append({
                        "startSec": float(buf[0]["startSec"]),
                        "endSec": max(float(buf[0]["startSec"]) + 0.3, float(buf[-1]["endSec"])),
                        "text": " ".join(x["word"] for x in buf),
                    })
                    buf = []
            buf.append(w)
        if buf:
            cues.append({
                "startSec": float(buf[0]["startSec"]),
                "endSec": max(float(buf[0]["startSec"]) + 0.3, float(buf[-1]["endSec"])),
                "text": " ".join(x["word"] for x in buf),
            })
        return cues

    cues = _build_cues(merged_words)
    render_dir = pathlib.Path("/tmp/seo-render")
    render_dir.mkdir(parents=True, exist_ok=True)

    vtt_parts = ["WEBVTT", ""]
    srt_parts = []
    for idx_cue, cue in enumerate(cues, start=1):
        vtt_parts.append(f"{idx_cue}")
        vtt_parts.append(f"{_fmt_ts(cue['startSec'], '.')} --> {_fmt_ts(cue['endSec'], '.')}")
        vtt_parts.append(cue["text"])
        vtt_parts.append("")

        srt_parts.append(f"{idx_cue}")
        srt_parts.append(f"{_fmt_ts(cue['startSec'], ',')} --> {_fmt_ts(cue['endSec'], ',')}")
        srt_parts.append(cue["text"])
        srt_parts.append("")

    (render_dir / "subtitles.vtt").write_text("\n".join(vtt_parts).strip() + "\n", encoding="utf-8")
    (render_dir / "subtitles.srt").write_text("\n".join(srt_parts).strip() + "\n", encoding="utf-8")
    (render_dir / "transcript.txt").write_text(full_transcript + "\n", encoding="utf-8")

    meta = {
        "durationSec": final_dur,
        "maxDurationSec": max_duration,
        "templateType": template,
        "wordCount": len(merged_words),
        "usedFallbackNarration": narration_budget.use_fallback,
        "cueCount": len(cues),
        "transcript": full_transcript,
        "scenes": scene_timings,
        "words": merged_words,
    }
    (MEDIA_DIR / "audio_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[tts] v3 requested_voice={voice} active_voice={active_voice} fallback={narration_budget.use_fallback} rate={tts_rate} final={final_dur:.2f}s scenes={len(scene_timings)} words={len(merged_words)} cues={len(cues)} bgm=studio_pad")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        print(f"[tts] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
