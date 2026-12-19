"""Pack release/theme.tar.gz deterministically for the Monitor theme hub.

Contents: theme.json, LICENSE, THIRD-PARTY-NOTICES.md, preview.png, dist/index.html.
Writes (default — the only assets a release publishes):
  release/theme.tar.gz          (the one name the hub's "从 GitHub 安装/更新" fetches)
  release/theme.tar.gz.sha256   (`sha256sum -c theme.tar.gz.sha256`)
With --versioned, also writes a human archive copy (never fetched by the hub):
  release/monitor-theme-<short>-<ver>.tar.gz
  release/monitor-theme-<short>-<ver>.tar.gz.sha256

Fixed mtime/uid/gid/mode so the same tree always yields the same archive bytes.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASE = ROOT / "release"


def add_file(tar: tarfile.TarFile, arcname: str, data: bytes, mode: int = 0o644) -> None:
    info = tarfile.TarInfo(arcname)
    info.size = len(data)
    info.mtime = 0
    info.mode = mode
    info.uid = info.gid = 0
    info.uname = info.gname = ""
    tar.addfile(info, io.BytesIO(data))


def main() -> None:
    parser = argparse.ArgumentParser(description="Deterministically pack release/theme.tar.gz")
    parser.add_argument(
        "--versioned",
        action="store_true",
        help="also write release/monitor-theme-<short>-<version>.tar.gz (+ .sha256); "
             "informational copy only — the hub and theme gallery only look for theme.tar.gz",
    )
    args = parser.parse_args()

    meta = json.loads((ROOT / "theme.json").read_text(encoding="utf-8"))
    for k in ("name", "short", "description", "version", "author", "url"):
        assert k in meta, f"theme.json missing {k}"
    assert re.fullmatch(r"[A-Za-z0-9_-]+", meta["short"]), f"bad short: {meta['short']}"
    assert re.fullmatch(r"\d+\.\d+\.\d+", meta["version"]), f"bad version: {meta['version']}"
    dist = ROOT / "dist" / "index.html"
    assert dist.exists(), "dist/index.html missing — run src/build.py first"

    files: list[tuple[str, bytes, int]] = []
    for name in ("theme.json", "LICENSE", "THIRD-PARTY-NOTICES.md"):
        assert (ROOT / name).exists(), f"{name} missing"
        files.append((name, (ROOT / name).read_bytes(), 0o644))
    if (ROOT / "preview.png").exists():
        files.append(("preview.png", (ROOT / "preview.png").read_bytes(), 0o644))
    files.append(("dist/index.html", dist.read_bytes(), 0o644))
    # any extra dist assets (none expected today, but keep the packer generic)
    for p in sorted((ROOT / "dist").rglob("*")):
        if p.is_file() and p.name != "index.html":
            files.append((str(p.relative_to(ROOT)).replace(os.sep, "/"), p.read_bytes(), 0o644))

    files.sort(key=lambda x: x[0])
    if RELEASE.exists():
        shutil.rmtree(RELEASE)
    RELEASE.mkdir()
    out = RELEASE / "theme.tar.gz"
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, data, mode in files:
            add_file(tar, name, data, mode)
    raw_tar = buf.getvalue()
    with open(out, "wb") as f:
        with gzip.GzipFile(filename="", mode="wb", fileobj=f, mtime=0, compresslevel=9) as gz:
            gz.write(raw_tar)
    blob = out.read_bytes()
    digest = hashlib.sha256(blob).hexdigest()
    (RELEASE / "theme.tar.gz.sha256").write_text(f"{digest}  theme.tar.gz\n", encoding="ascii", newline="")

    print(f"release/theme.tar.gz  {len(blob)} bytes  sha256 {digest}")
    for name, data, _ in files:
        print(f"  {name:28s} {len(data):>9d} bytes")
    print("release/theme.tar.gz.sha256")

    if args.versioned:
        versioned_name = f"monitor-theme-{meta['short']}-{meta['version']}.tar.gz"
        versioned = RELEASE / versioned_name
        versioned.write_bytes(blob)
        (RELEASE / f"{versioned_name}.sha256").write_text(f"{digest}  {versioned_name}\n", encoding="ascii", newline="")
        print(f"release/{versioned_name}  (same bytes as theme.tar.gz; informational copy)")
        print(f"release/{versioned_name}.sha256")


if __name__ == "__main__":
    main()
