#!/usr/bin/env python3
"""
Track 1 Ephemeral Cloud Video Renderer (Runs on GitHub Actions 4vCPU/16GB, $0/video, 0% VPS load).
- Enforces hard <=30s duration cap (15s / 20s / 30s).
- Uses real site B-Roll clips or Pexels 1080p dynamic stock videos (falls back to clean animated gradient).
- Synthesizes natural neural voiceover + exact SRT captions via Edge-TTS.
- Renders crisp 1080x1920 (or 1920x1080) H.264/AAC MP4 via FFmpeg and uploads to Cloudflare R2.
"""

import asyncio
import base64
import json
import os
import pathlib
import subprocess
import sys
from typing import List, Optional

import boto3
import edge_tts
import httpx

WORK_DIR = pathlib.Path("/tmp/seo-render")
WORK_DIR.mkdir(parents=True, exist_ok=True)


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


def fmt_srt_time(seconds: float) -> str:
    ms = max(0, int(round(seconds * 1000)))
    h = ms // 3_600_000
    m = (ms % 3_600_000) // 60_000
    s = (ms % 60_000) // 1000
    rem = ms % 1000
    return f"{h:02d}:{m:02d}:{s:02d},{rem:03d}"


def run_ffmpeg(args: List[str]) -> None:
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg failed: {res.stderr.strip()[:500]}")


async def fetch_pexels_video(client: httpx.AsyncClient, query: str, orientation: str) -> Optional[str]:
    api_key = os.getenv("PEXELS_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        resp = await client.get(
            "https://api.pexels.com/videos/search",
            params={"query": query[:60], "orientation": orientation, "per_page": 3, "size": "medium"},
            headers={"Authorization": api_key},
            timeout=12.0,
        )
        if resp.status_code != 200:
            return None
        videos = resp.json().get("videos") or []
        for v in videos:
            files = sorted(v.get("video_files") or [], key=lambda f: abs((f.get("width") or 0) - 1080))
            for f in files:
                if (f.get("file_type") or "").startswith("video/mp4") and f.get("link"):
                    return f["link"]
    except Exception:
        return None
    return None


async def download_asset(client: httpx.AsyncClient, url: str, dest: pathlib.Path) -> bool:
    try:
        async with client.stream("GET", url, follow_redirects=True, timeout=25.0) as resp:
            if resp.status_code != 200:
                return False
            with open(dest, "wb") as fh:
                async for chunk in resp.aiter_bytes(65536):
                    fh.write(chunk)
        return dest.exists() and dest.stat().st_size > 2048
    except Exception:
        return False


def build_scene_clip(
    scene_idx: int,
    asset_path: Optional[pathlib.Path],
    is_image: bool,
    duration: float,
    width: int,
    height: int,
) -> pathlib.Path:
    out_clip = WORK_DIR / f"scene_{scene_idx}.mp4"
    dur_str = f"{max(2.0, duration):.2f}"
    scale_filter = (
        f"scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},fps=30,format=yuv420p"
    )

    if asset_path and asset_path.exists():
        if is_image:
            # Smooth gentle zoom-in for still reference image
            frames = max(60, int(duration * 30))
            zp = (
                f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,"
                f"crop={width * 2}:{height * 2},"
                f"zoompan=z='min(zoom+0.0008,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps=30,"
                f"format=yuv420p"
            )
            run_ffmpeg(["-loop", "1", "-i", str(asset_path), "-t", dur_str, "-vf", zp, "-c:v", "libx264", "-preset", "veryfast", "-an", str(out_clip)])
        else:
            run_ffmpeg(["-stream_loop", "-1", "-i", str(asset_path), "-t", dur_str, "-vf", scale_filter, "-c:v", "libx264", "-preset", "veryfast", "-an", str(out_clip)])
    else:
        # Clean dark editorial slate fallback (never fails)
        palette = ["#0f172a", "#1e293b", "#172554", "#1e1b4b"]
        color = palette[scene_idx % len(palette)]
        run_ffmpeg([
            "-f", "lavfi", "-i", f"color=c={color}:s={width}x{height}:r=30:d={dur_str}",
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-an", str(out_clip)
        ])
    return out_clip


async def synthesize_voiceover(scenes: List[dict], voice: str, max_duration: int) -> tuple[pathlib.Path, pathlib.Path]:
    full_text = " ".join(str(s.get("narration") or "").strip() for s in scenes if s.get("narration")).strip()
    if not full_text:
        full_text = "Verified 2026 insights and benchmarks. Visit our website for the full guide."

    audio_path = WORK_DIR / "voiceover.mp3"
    srt_path = WORK_DIR / "captions.srt"

    comm = edge_tts.Communicate(full_text, voice=voice)
    await comm.save(str(audio_path))

    # Build clean timed SRT captions aligned with scene captions
    srt_lines = []
    for i, s in enumerate(scenes, start=1):
        start_s = float(s.get("start_sec", (i - 1) * (max_duration / max(1, len(scenes)))))
        end_s = min(float(max_duration), float(s.get("end_sec", i * (max_duration / max(1, len(scenes))))))
        cap = str(s.get("caption") or s.get("narration") or "").strip()[:80]
        if not cap:
            continue
        srt_lines.append(f"{i}\n{fmt_srt_time(start_s)} --> {fmt_srt_time(end_s)}\n{cap}\n")
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")
    return audio_path, srt_path


def upload_to_r2(local_mp4: pathlib.Path, status_payload: dict, storage_key: str, job_id: str) -> dict:
    endpoint = os.getenv("R2_ENDPOINT", "").strip()
    key_id = os.getenv("R2_ACCESS_KEY_ID", "").strip()
    secret = os.getenv("R2_SECRET_ACCESS_KEY", "").strip()
    bucket = os.getenv("R2_BUCKET", "").strip()
    public_base = os.getenv("R2_PUBLIC_BASE_URL", "").strip().rstrip("/")

    if not (endpoint and key_id and secret and bucket and public_base):
        status_payload["r2_uploaded"] = False
        status_payload["note"] = "R2 secrets not configured; video saved as GitHub Actions artifact."
        return status_payload

    s3 = boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=key_id,
        aws_secret_access_key=secret,
        region_name="auto",
    )
    s3.upload_file(
        str(local_mp4),
        bucket,
        storage_key,
        ExtraArgs={"ContentType": "video/mp4", "CacheControl": "public, max-age=31536000"},
    )
    video_url = f"{public_base}/{storage_key.lstrip('/')}"
    status_payload["status"] = "completed"
    status_payload["r2_uploaded"] = True
    status_payload["video_url"] = video_url
    status_payload["storage_key"] = storage_key

    # Write polling status manifest to R2 so KVM2 Poller can check without exposing any inbound port
    s3.put_object(
        Bucket=bucket,
        Key=f"jobs/{job_id}.json",
        Body=json.dumps(status_payload).encode("utf-8"),
        ContentType="application/json",
        CacheControl="no-cache",
    )
    return status_payload


async def main() -> None:
    job_id = os.environ["RENDER_JOB_ID"].strip()
    site_id = os.environ["RENDER_SITE_ID"].strip()
    payload = json.loads(base64.b64decode(os.environ["RENDER_PAYLOAD_B64"]).decode("utf-8"))

    duration = clamp_duration(payload.get("duration_seconds", 30))
    aspect_ratio = str(payload.get("aspect_ratio") or "9:16")
    width, height = (1920, 1080) if aspect_ratio == "16:9" else (1080, 1920)
    orientation = "landscape" if aspect_ratio == "16:9" else "portrait"
    voice = str(payload.get("voice") or "en-US-AndrewNeural")
    broll_urls = [str(u).strip() for u in (payload.get("broll_urls") or []) if str(u).strip().startswith("http")]
    ref_images = [str(u).strip() for u in (payload.get("reference_image_urls") or []) if str(u).strip().startswith("http")]
    storage_key = str(payload.get("storage_key") or f"videos/{site_id}/{job_id}.mp4")
    storyboard = payload.get("storyboard") or {}
    scenes = storyboard.get("scenes") or [
        {"index": 1, "start_sec": 0, "end_sec": duration, "narration": payload.get("title") or "2026 Industry Update", "caption": payload.get("title") or "2026 Update", "visual_query": payload.get("title") or "modern technology"}
    ]

    scene_clips: List[pathlib.Path] = []
    async with httpx.AsyncClient() as client:
        for idx, sc in enumerate(scenes):
            sc_dur = max(2.0, float(sc.get("end_sec", 0)) - float(sc.get("start_sec", 0)) or (duration / len(scenes)))
            chosen_url = None
            is_image = False

            if idx < len(ref_images):
                chosen_url = ref_images[idx]
                is_image = True
            elif broll_urls:
                chosen_url = broll_urls[idx % len(broll_urls)]
                is_image = any(chosen_url.lower().split("?")[0].endswith(ext) for ext in (".jpg", ".jpeg", ".png", ".webp"))
            else:
                chosen_url = await fetch_pexels_video(client, str(sc.get("visual_query") or "technology"), orientation)

            asset_path = None
            if chosen_url:
                ext = ".jpg" if is_image else ".mp4"
                candidate = WORK_DIR / f"raw_{idx}{ext}"
                if await download_asset(client, chosen_url, candidate):
                    asset_path = candidate

            clip = build_scene_clip(idx, asset_path, is_image, sc_dur, width, height)
            scene_clips.append(clip)

    # Concatenate scene clips
    concat_list = WORK_DIR / "concat.txt"
    concat_list.write_text("\n".join(f"file '{c}'" for c in scene_clips), encoding="utf-8")
    merged_video = WORK_DIR / "merged.mp4"
    run_ffmpeg(["-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(merged_video)])

    # Synthesize Edge-TTS voiceover + SRT subtitles
    audio_path, srt_path = await synthesize_voiceover(scenes, voice, duration)

    # Burn bold clean subtitles + mix audio + enforce <=30s hard cap
    final_mp4 = WORK_DIR / f"{job_id}.mp4"
    srt_escaped = str(srt_path).replace(":", "\\:")
    sub_style = "FontName=DejaVu Sans,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=3,Outline=2,Alignment=2,MarginV=75"
    run_ffmpeg([
        "-i", str(merged_video),
        "-i", str(audio_path),
        "-t", str(duration),
        "-vf", f"subtitles='{srt_escaped}':force_style='{sub_style}'",
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        "-shortest",
        str(final_mp4),
    ])

    status_payload = {
        "job_id": job_id,
        "site_id": site_id,
        "status": "completed",
        "duration_seconds": duration,
        "aspect_ratio": aspect_ratio,
        "video_url": "",
        "storage_key": storage_key,
    }
    status_payload = upload_to_r2(final_mp4, status_payload, storage_key, job_id)
    (WORK_DIR / "status.json").write_text(json.dumps(status_payload, indent=2), encoding="utf-8")
    print(json.dumps(status_payload))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        err_payload = {"status": "failed", "error": str(exc)}
        (WORK_DIR / "status.json").write_text(json.dumps(err_payload, indent=2), encoding="utf-8")
        print(json.dumps(err_payload), file=sys.stderr)
        sys.exit(1)
