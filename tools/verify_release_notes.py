"""Gate release notes before a tag is published (also run by release.yml).

Usage:
  python3 tools/verify_release_notes.py            # theme.json 当前版本
  python3 tools/verify_release_notes.py --tag 1.1.0
  python3 tools/verify_release_notes.py --all      # release-notes/ 下所有 x.y.z.md

Why: release.yml publishes with `gh release create --notes-file` and no
`--generate-notes`. A missing or half-written note must fail before the tag is
published, because the hub's "从 GitHub 更新" picks up a new release immediately.

Notes are short and reader-facing: a descriptive `##` title, one-line bullets
for what changed, then a one-line install/upgrade hint after `---`. No dev
diary, gate counts, asset lists, `<details>` blocks or Full Changelog links.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NOTES = ROOT / "release-notes"
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
MIN_CHARS = 120
PLACEHOLDER_RE = re.compile(r"(?i)\b(TODO|TBD|FIXME)\b|待核对|待确认|待补|占位")
ALLOWED_URL_PREFIXES = (
    "https://github.com/akanotanin/monitor-theme-pelagia",
    "https://github.com/monitor-probe/monitor",
)

failures: list[str] = []
current = ""


def check(cond: bool, msg: str) -> None:
    if not cond:
        failures.append(f"{current}: {msg}")
        print("FAIL", msg)
    else:
        print("ok  ", msg)


def verify(tag: str) -> None:
    global current
    current = tag
    path = NOTES / f"{tag}.md"
    print(f"\n== release-notes/{tag}.md ==")
    check(path.exists(), f"release-notes/{tag}.md exists")
    if not path.exists():
        return
    text = path.read_text(encoding="utf-8")
    stripped = text.strip()
    lines = [ln.strip() for ln in text.splitlines()]

    check(len(stripped) >= MIN_CHARS, f"note is substantial ({len(stripped)} chars >= {MIN_CHARS})")
    check(PLACEHOLDER_RE.search(text) is None, "no TODO / 待核对 / 待确认 placeholders left")

    first = next((ln for ln in lines if ln), "")
    check(first.startswith("## ") and len(first) > 3, "opens with a descriptive ## title")
    check(re.match(r"^##\s+\d+\.\d+\.\d+\b", first) is None, "version number stays in the release title, not the body heading")

    bullets = [ln for ln in lines if re.match(r"^[-*]\s+\S", ln)]
    check(len(bullets) >= 1, "has at least one '- ' bullet")
    check(len(bullets) <= 10, "bullets stay concise (<= 10)")

    check(re.search(r"(?m)^---\s*$", text) is not None, "separates the change list with a --- rule")
    check(re.search(r"(?m)^\*\*(升级|安装)\*\*：", text) is not None, "ends with a one-line **升级** / **安装** hint")

    check("<details" not in text.lower(), "no <details> fold blocks")
    check("###" not in text, "no ### subsections")
    check("Full Changelog" not in text, "no Full Changelog link")
    urls = re.findall(r"https?://[^\s)>\]'\"]+", text)
    check(all(u.startswith(ALLOWED_URL_PREFIXES) for u in urls),
          "only repository links (if any); no external/private URLs")


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="校验 release-notes/<version>.md 是否可发布")
    parser.add_argument("--tag", help="要校验的 tag/版本（默认取 theme.json 的 version）")
    parser.add_argument("--all", action="store_true", help="校验 release-notes/ 下所有 x.y.z.md")
    args = parser.parse_args()

    version = json.loads((ROOT / "theme.json").read_text(encoding="utf-8")).get("version", "")
    if args.all:
        files = sorted(p.stem for p in NOTES.glob("*.md") if VERSION_RE.fullmatch(p.stem))
        if not files:
            print("FAIL release-notes/ 下没有 x.y.z.md")
            return 1
        if version and version not in files:
            print("\n== current ==")
            print(f"FAIL release-notes/{version}.md (theme.json version) is missing")
            failures.append(f"current: release-notes/{version}.md missing")
        for tag in files:
            verify(tag)
    else:
        tag = args.tag or version
        if not VERSION_RE.fullmatch(tag or ""):
            print(f"FAIL tag must be x.y.z, got {tag!r}")
            return 1
        verify(tag)

    print()
    if failures:
        print(f"{len(failures)} FAIL")
        return 1
    print("ALL OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
