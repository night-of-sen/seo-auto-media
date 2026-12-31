"""Publish only validated Global Fact Hub render pairs to MatrixHub's release feed."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

REPO = "night-of-sen/seo-auto-media"
TAG = "seo-auto-videos"
API = f"repos/{REPO}/releases"
SITE = "globalfacthub"
MAX_PACK = 2 * 1024 * 1024
MAX_VIDEO = 200 * 1024 * 1024


class Blocked(Exception):
    pass


def require(ok, reason):
    if not ok:
        raise Blocked(reason)


def gh(*args):
    proc = subprocess.run(["gh", *args], capture_output=True, timeout=180)
    require(proc.returncode == 0, "GITHUB_REQUEST_FAILED")
    return proc.stdout


def catalog():
    info = json.loads(gh("api", API + "/tags/" + TAG))
    require(info["tag_name"] == TAG and not info["draft"] and not info["prerelease"],
            "WRONG_RELEASE")
    rows = info["assets"]
    if len(rows) >= 30:
        pages = json.loads(gh("api", f"{API}/{int(info['id'])}/assets?per_page=100",
                              "--paginate", "--slurp"))
        rows = [row for page in pages for row in page]
    index = {row["name"]: row for row in rows}
    require(len(rows) == len(index), "AMBIGUOUS_RELEASE")
    return index


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "DUPLICATE_JSON_KEY")
    return result


def metadata(raw, job):
    require(0 < len(raw) <= MAX_PACK, "INVALID_AIO_SIZE")
    pack = json.loads(raw, object_pairs_hook=unique)
    require(pack["job_id"] == job and pack["site_id"] == SITE
            and pack["files"]["mp4"] == job + ".mp4"
            and pack["files"]["aio_json"] == job + ".aio.json", "AIO_IDENTITY")
    title = pack.get("title")
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 100:
        title = pack.get("youtube_title") or title
    require(isinstance(title, str) and 1 <= len(title.strip()) <= 120, "AIO_TITLE")
    require(not re.search(r"(?i)\bbearer\s+|\b(?:token|password|secret|api_key|access_token|refresh_token|client_secret|mx_code)\s*[:=]",
                          raw.decode("utf-8")), "SENSITIVE_METADATA")
    return pack


def signature(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size > 0,
            "MISSING_RENDER_FILE")
    with path.open("rb") as stream:
        return path.stat().st_size, "sha256:" + hashlib.file_digest(stream, "sha256").hexdigest()


def matches(asset, expected):
    return asset["state"] == "uploaded" and (asset["size"], asset["digest"]) == expected


def stable(pack):
    # The existing AIO builder sets this timestamp again on every retry.
    obj = dict(pack)
    obj["video_object_schema"] = dict(obj.get("video_object_schema", {}))
    obj["video_object_schema"].pop("uploadDate", None)
    return obj


def publish(root, site, job):
    require(site == SITE and re.fullmatch(r"vid-globalfacthub-[A-Za-z0-9_-][A-Za-z0-9_.-]*", job)
            and len(job) <= 200 and not re.search(r"[._-](test|preview|draft)(?:[._-]|$)", job, re.I),
            "INVALID_JOB")
    mp4 = root / (job + ".mp4")
    aio = root / (job + ".aio.json")
    video = signature(mp4)
    require(video[0] <= MAX_VIDEO and signature(aio)[0] <= MAX_PACK, "EXCESS_SIZE")
    pack = metadata(aio.read_bytes(), job)
    sha = video[1].split(":")[1]
    require(pack.get("mp4_sha256", sha) == sha, "AIO_HASH_MISMATCH")
    pack["mp4_sha256"] = sha
    siblings = []
    for field, ext in (("thumbnail", "jpg"), ("vtt", "vtt"), ("srt", "srt")):
        name = pack["files"].get(field)
        if name:
            require(name == job + "." + ext, "AIO_SIBLING_MISMATCH")
            siblings.append(root / name)
    expected = {path.name: signature(path) for path in siblings}
    expected[mp4.name] = video
    encoded = json.dumps(pack, ensure_ascii=False, indent=2, allow_nan=False).encode()
    require(len(encoded) <= MAX_PACK, "INVALID_AIO_SIZE")
    assets = catalog()
    for name, proof in expected.items():
        require(name not in assets or matches(assets[name], proof), "RELEASE_CONTENT_CONFLICT")
    existing = assets.get(aio.name)
    if existing:
        require(existing["state"] == "uploaded" and 0 < existing["size"] <= MAX_PACK,
                "INVALID_RELEASE_AIO")
        raw = gh("api", f"{API}/assets/{int(existing['id'])}", "-H", "Accept: application/octet-stream")
        proof = (len(raw), "sha256:" + hashlib.sha256(raw).hexdigest())
        require(matches(existing, proof), "CORRUPT_RELEASE_AIO")
        original = metadata(raw, job)
        if "mp4_sha256" not in original and mp4.name in assets:
            # Both original objects exist and the advertised MP4 digest matched.
            original["mp4_sha256"] = sha
        require(stable(original) == stable(pack), "RELEASE_AIO_CONFLICT")
        expected[aio.name] = proof
    else:
        aio.write_bytes(encoded)
        expected[aio.name] = signature(aio)
    # The scheduler treats MP4 as the ready signal. Never replace an existing
    # asset, even if an overlapping job publishes one after the catalog read.
    added = 0
    for path in [*siblings, aio, mp4]:
        if path.name not in assets:
            require(signature(path) == expected[path.name], "RENDER_DRIFT")
            gh("release", "upload", TAG, str(path), "--repo", REPO)
            added += 1
    final = catalog() if added else assets
    require(all(name in final and matches(final[name], proof) for name, proof in expected.items()),
            "INCOMPLETE_RELEASE")
    return added


def main():
    try:
        require(os.environ["GITHUB_REPOSITORY"] == REPO, "WRONG_REPOSITORY")
        count = publish(Path("/tmp/seo-render"), os.environ["RENDER_SITE_ID"],
                        os.environ["RENDER_JOB_ID"])
        print("GFH_PAIR_VERIFIED added=" + str(count))
    except Blocked as exc:
        print("GFH_PAIR_BLOCKED", str(exc))
        return 1
    except Exception:
        # Avoid logging payloads, local data, API errors or authentication headers.
        print("GFH_PAIR_BLOCKED INVALID_RENDER_OR_GITHUB_RESPONSE")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
