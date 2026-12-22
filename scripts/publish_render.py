"""Publish a complete render before advertising its URL to the scheduler."""

import base64
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit


CONTENT_TYPES = {
    "mp4": "video/mp4",
    "vtt": "text/vtt",
    "srt": "application/x-subrip",
    "jpg": "image/jpeg",
    "aio.json": "application/json",
}


def identifier(value):
    if not re.fullmatch(r"[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,199}", value):
        raise ValueError("Invalid render identifier")
    return value


def storage_mode(payload, job, site, base):
    mode = "r2" if base else "release"
    if payload.get("job_id", job) != job or payload.get("site_id", site) != site:
        raise ValueError("Render identifiers disagree")
    if payload.get("storage_mode", mode) != mode:
        raise ValueError("Render storage modes disagree")
    if base:
        url = urlsplit(base)
        if url.scheme != "https" or not url.hostname or url.username or url.query or url.fragment:
            raise ValueError("Invalid public URL")
    return mode


def publish(client, bucket, base, job, site, success, directory):
    def receipt(**fields):
        client.put_object(
            Bucket=bucket,
            Key=f"jobs/{job}.json",
            Body=json.dumps({"job_id": job, "site_id": site, **fields}).encode(),
            ContentType="application/json",
            CacheControl="no-store",
        )

    if not success:
        receipt(status="failed", error="Render failed or was cancelled")
        return

    prefix = f"videos/{site}/{job}"
    files = {ext: directory / f"{job}.{ext}" for ext in CONTENT_TYPES}
    try:
        if any(not path.is_file() or path.is_symlink() or not path.stat().st_size for path in files.values()):
            raise ValueError("Incomplete render")
        pack = json.loads(files["aio.json"].read_text(encoding="utf-8"))
        if pack.get("job_id") != job or pack.get("site_id") != site:
            raise ValueError("Invalid metadata")
        for ext, path in files.items():
            client.upload_file(
                str(path), bucket, f"{prefix}.{ext}",
                ExtraArgs={"ContentType": CONTENT_TYPES[ext], "CacheControl": "public, max-age=31536000"},
            )
    except Exception:
        receipt(status="failed", error="Render output validation or upload failed")
        raise

    # A network error on this last write might be a lost response. Never
    # overwrite a potentially successful receipt with a failure in that case.
    receipt(
        status="completed", video_url=f"{base}/{prefix}.mp4", storage_key=f"{prefix}.mp4",
        caption_vtt_url=f"{base}/{prefix}.vtt", caption_srt_url=f"{base}/{prefix}.srt",
        thumbnail_url=f"{base}/{prefix}.jpg", aio_pack=pack,
    )


def main():
    env = os.environ
    job = identifier(env["RENDER_JOB_ID"])
    site = identifier(env["RENDER_SITE_ID"])
    base = env.get("R2_PUBLIC_BASE_URL", "").strip().rstrip("/")
    if sys.argv[1] == "validate":
        payload = json.loads(base64.b64decode(env["RENDER_PAYLOAD_B64"], validate=True))
        mode = storage_mode(payload, job, site, base)
        with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            print(f"mode={mode}", file=out)
        return

    import boto3
    from botocore.config import Config

    if not all(env.get(k) for k in ("R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")):
        raise ValueError("Incomplete R2 configuration")
    client = boto3.client(
        "s3", endpoint_url=env["R2_ENDPOINT"], region_name="auto",
        aws_access_key_id=env["R2_ACCESS_KEY_ID"], aws_secret_access_key=env["R2_SECRET_ACCESS_KEY"],
        config=Config(connect_timeout=5, read_timeout=20, retries={"mode": "standard", "total_max_attempts": 3}),
    )
    publish(client, env["R2_BUCKET"], base, job, site, env["RENDER_STATUS"] == "success", Path("/tmp/seo-render"))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # SDK exceptions can include private endpoint, object and credential details.
        sys.exit("Render storage check or upload failed. Check inputs, files and R2 configuration.")
