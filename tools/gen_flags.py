"""Build build/flags.json (iso2 -> data:image/png;base64,...) from a flag PNG directory.

Flags are tiny 40x27 PNGs; embedding them keeps the theme single-file and offline.
Usage: python tools/gen_flags.py <dir-with-<cc>.png>
"""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: gen_flags.py <flags-dir>")
    src = Path(sys.argv[1])
    out = {}
    for p in sorted(src.glob("*.png")):
        cc = p.stem.lower()
        if len(cc) != 2 or not cc.isalpha():
            continue
        b64 = base64.b64encode(p.read_bytes()).decode("ascii")
        out[cc] = "data:image/png;base64," + b64
    dest = ROOT / "build" / "flags.json"
    dest.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print("wrote", dest, len(out), "flags", dest.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
