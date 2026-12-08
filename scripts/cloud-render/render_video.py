#!/usr/bin/env python3
"""
Track 1 Ephemeral Cloud Video Renderer (Runs on GitHub Actions 4vCPU/16GB, $0/video, 0% VPS load).
- Enforces hard <=30s duration cap (15s / 20s / 30s).
- Visual source waterfall (zero-config, never blank):
    1. Site / user reference_image_urls & broll_urls
    2. Pexels 1080p dynamic stock videos (if PEXELS_API_KEY is set)
    3. Free zero-key HD photography via Wikimedia Commons & Openverse + Ken Burns motion
    4. Rich animated gradient + editorial typography card fallback
- Synthesizes natural neural voiceover via Edge-TTS, measures exact audio duration via ffprobe,
  and proportionally syncs all storyboard scenes & bold safe-zone captions to the voiceover.
- Renders crisp 1080x1920 (or 1920x1080) H.264/AAC MP4 via FFmpeg.
"""

import asyncio
import base64
import json
import os
import pathlib
import re
import subprocess
import sys
import textwrap
from typing import List, Optional, Tuple

import boto3
import edge_tts
import httpx

WORK_DIR = pathlib.Path("/tmp/seo-render")
WORK_DIR.mkdir(parents=True, exist_ok=True)
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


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


def run_ffmpeg(args: List[str]) -> None:
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg failed: {res.stderr.strip()[:600]}")


def probe_duration(media_path: pathlib.Path, fallback: float = 15.0) -> float:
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
                str(media_path),
            ],
            capture_output=True,
            text=True,
        )
        val = float(res.stdout.strip())
        if val > 0.5:
            return val
    except Exception:
        pass
    return fallback


def escape_drawtext(text: str) -> str:
    """Escape text safely for FFmpeg drawtext filter."""
    clean = re.sub(r"[\r\n\t]+", " ", str(text or "")).strip()
    clean = clean.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'").replace("%", "\\%")
    return clean


def clean_query_keywords(raw_query: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", str(raw_query or "").lower())
    stop = {"the", "and", "for", "with", "from", "that", "this", "into", "over", "near", "your", "close", "shot"}
    filtered = [w for w in words if len(w) >= 3 and w not in stop]
    return " ".join(filtered[:4]) or "technology modern"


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


async def fetch_free_stock_image(client: httpx.AsyncClient, query: str, used_urls: set) -> Optional[str]:
    """Zero-API-key HD photo lookup via Openverse + Wikimedia Commons."""
    q = clean_query_keywords(query)
    headers = {"User-Agent": "SEOAutoMediaWorker/1.0 (https://github.com/night-of-sen/seo-auto-media)"}

    # 1. Openverse (Creative Commons high-res photography, no key required)
    try:
        resp = await client.get(
            "https://api.openverse.org/v1/images/",
            params={"q": q, "page_size": 8},
            headers=headers,
            timeout=10.0,
        )
        if resp.status_code == 200:
            for item in resp.json().get("results") or []:
                url = str(item.get("url") or "").strip()
                w = int(item.get("width") or 0)
                h = int(item.get("height") or 0)
                if (
                    url.startswith("https://")
                    and url not in used_urls
                    and (w == 0 or w >= 600)
                    and (h == 0 or h >= 400)
                    and any(url.lower().split("?")[0].endswith(ext) for ext in (".jpg", ".jpeg", ".png", ".webp"))
                ):
                    used_urls.add(url)
                    return url
    except Exception:
        pass

    # 2. Wikimedia Commons fallback (no key required, high reliability)
    try:
        resp = await client.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query",
                "generator": "search",
                "gsrnamespace": 6,
                "gsrsearch": f"{q} filetype:bitmap",
                "gsrlimit": 8,
                "prop": "imageinfo",
                "iiprop": "url|size|mime",
                "iiurlwidth": 1280,
                "format": "json",
            },
            headers=headers,
            timeout=10.0,
        )
        if resp.status_code == 200:
            pages = (resp.json().get("query") or {}).get("pages") or {}
            for page in pages.values():
                infos = page.get("imageinfo") or []
                if not infos:
                    continue
                info = infos[0]
                mime = str(info.get("mime") or "")
                url = str(info.get("thumburl") or info.get("url") or "").strip()
                if (
                    url.startswith("https://")
                    and url not in used_urls
                    and mime in ("image/jpeg", "image/png", "image/webp")
                ):
                    used_urls.add(url)
                    return url
    except Exception:
        pass

    return None


async def download_asset(client: httpx.AsyncClient, url: str, dest: pathlib.Path) -> bool:
    headers = {"User-Agent": "SEOAutoMediaWorker/1.0 (https://github.com/night-of-sen/seo-auto-media)"}
    try:
        async with client.stream("GET", url, headers=headers, follow_redirects=True, timeout=22.0) as resp:
            if resp.status_code != 200:
                return False
            with open(dest, "wb") as fh:
                async for chunk in resp.aiter_bytes(65536):
                    fh.write(chunk)
        return dest.exists() and dest.stat().st_size > 4096
    except Exception:
        return False


def build_scene_clip(
    scene_idx: int,
    asset_path: Optional[pathlib.Path],
    is_image: bool,
    duration: float,
    width: int,
    height: int,
    caption: str,
    narration: str,
    brand_label: str,
    camera_motion: str = "slow_push_in",
) -> pathlib.Path:
    out_clip = WORK_DIR / f"scene_{scene_idx}.mp4"
    dur_val = max(1.8, float(duration))
    dur_str = f"{dur_val:.2f}"
    frames = max(54, int(round(dur_val * 30)))

    # Write wrapped caption & subtitle files to avoid shell/filter escaping edge cases
    cap_text = str(caption or "").strip()
    if not cap_text:
        cap_text = " ".join(str(narration or "").split()[:6])
    cap_wrapped = "\n".join(textwrap.wrap(cap_text.upper(), width=18 if width < height else 32)[:3])
    cap_file = WORK_DIR / f"cap_{scene_idx}.txt"
    cap_file.write_text(cap_wrapped or "2026 INSIGHTS", encoding="utf-8")

    nar_wrapped = "\n".join(textwrap.wrap(str(narration or "").strip(), width=28 if width < height else 52)[:3])
    nar_file = WORK_DIR / f"nar_{scene_idx}.txt"
    nar_file.write_text(nar_wrapped, encoding="utf-8")

    brand_file = WORK_DIR / f"brand_{scene_idx}.txt"
    brand_file.write_text(str(brand_label or "SEO AUTO").upper()[:26], encoding="utf-8")

    font_b = FONT_BOLD if pathlib.Path(FONT_BOLD).exists() else FONT_REG
    is_vertical = height > width
    cap_size = 64 if is_vertical else 56
    nar_size = 38 if is_vertical else 34
    brand_size = 30 if is_vertical else 28
    cap_y = int(height * 0.56) if is_vertical else int(height * 0.60)
    nar_y = int(height * 0.72) if is_vertical else int(height * 0.76)

    # Dark cinematic gradient band + crisp broadcast typography in safe zone
    overlay_filters = [
        f"drawbox=x=0:y={int(height * 0.48)}:w=iw:h={int(height * 0.44)}:color=black@0.58:t=fill",
        f"drawbox=x=0:y=0:w=iw:h={int(height * 0.12)}:color=black@0.42:t=fill",
        f"drawbox=x=48:y={int(height * 0.045)}:w=10:h=44:color=#38bdf8@0.95:t=fill",
        f"drawtext=fontfile='{font_b}':textfile='{brand_file}':fontsize={brand_size}:fontcolor=#e2e8f0:x=74:y={int(height * 0.052)}",
        f"drawtext=fontfile='{font_b}':textfile='{cap_file}':fontsize={cap_size}:fontcolor=#ffffff:line_spacing=12:borderw=4:bordercolor=black@0.85:x=(w-text_w)/2:y={cap_y}",
    ]
    if nar_wrapped:
        overlay_filters.append(
            f"drawtext=fontfile='{FONT_REG}':textfile='{nar_file}':fontsize={nar_size}:fontcolor=#f1f5f9:line_spacing=10:borderw=2:bordercolor=black@0.8:x=(w-text_w)/2:y={nar_y}"
        )
    # Animated accent progress bar
    overlay_filters.append(
        f"drawbox=x=0:y={int(height * 0.91)}:w='iw*(t/{dur_str})':h=12:color=#38bdf8@0.95:t=fill"
    )
    overlay_chain = ",".join(overlay_filters)

    if asset_path and asset_path.exists():
        try:
            if is_image:
                motion = str(camera_motion or "slow_push_in")
                if motion == "zoom_out":
                    zp_expr = f"z='max(1.16-0.0009*on,1.0)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
                elif motion in ("pan_right", "pan_left"):
                    zp_expr = f"z='1.12':x='(iw-iw/zoom)*on/{frames}':y='ih/2-(ih/zoom/2)'"
                else:
                    zp_expr = f"z='min(zoom+0.0009,1.16)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
                vf = (
                    f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,"
                    f"crop={width * 2}:{height * 2},"
                    f"zoompan={zp_expr}:d={frames}:s={width}x{height}:fps=30,"
                    f"{overlay_chain},format=yuv420p"
                )
                run_ffmpeg(["-loop", "1", "-i", str(asset_path), "-t", dur_str, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-an", str(out_clip)])
                return out_clip
            else:
                vf = (
                    f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                    f"crop={width}:{height},fps=30,{overlay_chain},format=yuv420p"
                )
                run_ffmpeg(["-stream_loop", "-1", "-i", str(asset_path), "-t", dur_str, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-an", str(out_clip)])
                return out_clip
        except Exception as exc:
            print(f"[warn] Scene {scene_idx} asset render failed ({exc}); using stylized card fallback", file=sys.stderr)

    # Stylized editorial gradient motion card fallback (never a blank box)
    palettes = [
        ("#0f172a", "#1d4ed8"),
        ("#1e1b4b", "#7c3aed"),
        ("#0c4a6e", "#0284c7"),
        ("#111827", "#059669"),
    ]
    c1, c2 = palettes[scene_idx % len(palettes)]
    bg_vf = (
        f"drawbox=x=0:y=0:w=iw:h=ih:color={c1}:t=fill,"
        f"drawbox=x=0:y=0:w=iw:h={int(height * 0.52)}:color={c2}@0.38:t=fill,"
        f"drawbox=x={int(width * 0.08)}:y={int(height * 0.22)}:w={int(width * 0.84)}:h=8:color=#38bdf8@0.85:t=fill,"
        f"{overlay_chain},format=yuv420p"
    )
    run_ffmpeg([
        "-f", "lavfi", "-i", f"color=c={c1}:s={width}x{height}:r=30:d={dur_str}",
        "-vf", bg_vf,
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-an", str(out_clip),
    ])
    return out_clip


async def synthesize_voiceover(scenes: List[dict], voice: str) -> Tuple[pathlib.Path, float]:
    full_text = " ".join(str(s.get("narration") or "").strip() for s in scenes if s.get("narration")).strip()
    if not full_text:
        full_text = "Verified 2026 insights and benchmarks. Visit our website for the full guide."

    audio_path = WORK_DIR / "voiceover.mp3"
    comm = edge_tts.Communicate(full_text, voice=voice)
    await comm.save(str(audio_path))
    actual_dur = probe_duration(audio_path, fallback=15.0)
    return audio_path, actual_dur


def upload_to_r2(local_mp4: pathlib.Path, status_payload: dict, storage_key: str, job_id: str) -> dict:
    endpoint = os.getenv("R2_ENDPOINT", "").strip()
    key_id = os.getenv("R2_ACCESS_KEY_ID", "").strip()
    secret = os.getenv("R2_SECRET_ACCESS_KEY", "").strip()
    bucket = os.getenv("R2_BUCKET", "").strip()
    public_base = os.getenv("R2_PUBLIC_BASE_URL", "").strip().rstrip("/")

    if not (endpoint and key_id and secret and bucket and public_base):
        status_payload["r2_uploaded"] = False
        status_payload["note"] = "R2 secrets not configured; video uploaded to GitHub Releases CDN."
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

    max_duration = clamp_duration(payload.get("duration_seconds", 30))
    aspect_ratio = str(payload.get("aspect_ratio") or "9:16")
    width, height = (1920, 1080) if aspect_ratio == "16:9" else (1080, 1920)
    orientation = "landscape" if aspect_ratio == "16:9" else "portrait"
    voice = str(payload.get("voice") or "en-US-AndrewNeural")
    broll_urls = [str(u).strip() for u in (payload.get("broll_urls") or []) if str(u).strip().startswith("http")]
    ref_images = [str(u).strip() for u in (payload.get("reference_image_urls") or []) if str(u).strip().startswith("http")]
    storage_key = str(payload.get("storage_key") or f"videos/{site_id}/{job_id}.mp4")
    storyboard = payload.get("storyboard") or {}
    scenes = storyboard.get("scenes") or [
        {"index": 1, "start_sec": 0, "end_sec": max_duration, "narration": payload.get("title") or "2026 Industry Update", "caption": payload.get("title") or "2026 Update", "visual_query": payload.get("title") or "modern technology"}
    ]

    # 1. Synthesize Edge-TTS voiceover FIRST so scene timings match real spoken audio (clamped <=30s)
    audio_path, audio_dur = await synthesize_voiceover(scenes, voice)
    target_duration = min(float(max_duration), max(5.0, audio_dur + 0.6))

    # Proportionally allocate target_duration across scenes by narration word count
    weights = [max(3, len(str(s.get("narration") or s.get("caption") or "").split())) for s in scenes]
    total_w = sum(weights) or len(scenes)
    scene_durations = [max(2.0, target_duration * (w / total_w)) for w in weights]

    # 2. Fetch real visual assets per scene (Ref Images -> Site B-Roll -> Pexels -> Free Openverse/Wikimedia)
    scene_clips: List[pathlib.Path] = []
    used_urls: set = set()
    async with httpx.AsyncClient() as client:
        for idx, sc in enumerate(scenes):
            sc_dur = scene_durations[idx]
            chosen_url = None
            is_image = False

            if idx < len(ref_images):
                chosen_url = ref_images[idx]
                is_image = True
            elif broll_urls:
                chosen_url = broll_urls[idx % len(broll_urls)]
                is_image = any(chosen_url.lower().split("?")[0].endswith(ext) for ext in (".jpg", ".jpeg", ".png", ".webp"))
            else:
                v_query = str(sc.get("visual_query") or payload.get("title") or "technology")
                chosen_url = await fetch_pexels_video(client, v_query, orientation)
                if not chosen_url:
                    chosen_url = await fetch_free_stock_image(client, v_query, used_urls)
                    is_image = bool(chosen_url)

            asset_path = None
            if chosen_url:
                ext = ".jpg" if is_image else ".mp4"
                candidate = WORK_DIR / f"raw_{idx}{ext}"
                if await download_asset(client, chosen_url, candidate):
                    asset_path = candidate

            clip = build_scene_clip(
                scene_idx=idx,
                asset_path=asset_path,
                is_image=is_image,
                duration=sc_dur,
                width=width,
                height=height,
                caption=str(sc.get("caption") or ""),
                narration=str(sc.get("narration") or ""),
                brand_label=site_id,
                camera_motion=str(sc.get("camera_motion") or "slow_push_in"),
            )
            scene_clips.append(clip)

    # 3. Concatenate scene clips
    concat_list = WORK_DIR / "concat.txt"
    concat_list.write_text("\n".join(f"file '{c}'" for c in scene_clips), encoding="utf-8")
    merged_video = WORK_DIR / "merged.mp4"
    run_ffmpeg(["-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(merged_video)])

    # 4. Mix voiceover + enforce <=30s hard cap
    final_mp4 = WORK_DIR / f"{job_id}.mp4"
    run_ffmpeg([
        "-i", str(merged_video),
        "-i", str(audio_path),
        "-t", f"{min(float(max_duration), target_duration):.2f}",
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "copy",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        str(final_mp4),
    ])

    status_payload = {
        "job_id": job_id,
        "site_id": site_id,
        "status": "completed",
        "duration_seconds": round(min(float(max_duration), target_duration), 1),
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
