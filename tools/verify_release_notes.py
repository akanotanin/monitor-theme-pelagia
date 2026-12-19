"""Gate release notes before a tag is published (also run by release.yml).

Usage:
  python3 tools/verify_release_notes.py            # theme.json 当前版本
  python3 tools/verify_release_notes.py --tag 1.1.0
  python3 tools/verify_release_notes.py --all      # release-notes/ 下所有 x.y.z.md

Why: release.yml publishes with `gh release create --notes-file` and no
`--generate-notes`. A missing or half-written note must fail before the tag is
published, because the hub's "从 GitHub 更新" and the theme gallery pick up a new
release immediately. The checks are about structure and facts, not exact
wording: a one-line lead, what changed, probe definitions, install/upgrade and
checksum, hub/browser compatibility, a full-diff link, and honest limits.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NOTES = ROOT / "release-notes"
REPO = "https://github.com/akanotanin/monitor-theme-pelagia"
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
MIN_CHARS = 800
PLACEHOLDER_RE = re.compile(r"(?i)\b(TODO|TBD|FIXME)\b|待核对|待确认|待补|占位")

failures: list[str] = []
current = ""


def check(cond: bool, msg: str) -> None:
    if not cond:
        failures.append(f"{current}: {msg}")
        print("FAIL", msg)
    else:
        print("ok  ", msg)


def heading(text: str, pattern: str) -> re.Match[str] | None:
    return re.search(rf"(?m)^##\s*.*(?:{pattern})", text)


def section(text: str, pattern: str) -> str | None:
    """Body of the first level-2 section whose heading matches pattern."""
    m = heading(text, pattern)
    if not m:
        return None
    rest = text[m.end():]
    nxt = re.search(r"(?m)^##\s", rest)
    return rest[: nxt.start()] if nxt else rest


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

    check(len(stripped) >= MIN_CHARS, f"note is substantial ({len(stripped)} chars >= {MIN_CHARS})")
    check(PLACEHOLDER_RE.search(text) is None, "no TODO / 待核对 / 待确认 placeholders left")
    first = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
    check(first.startswith(">"), "opens with a one-line blockquote lead (探针视角的一句话)")

    # 本版看点
    block = section(text, "本版看点|看点|本版变更|变更")
    check(block is not None, "has a 本版看点 section")
    if block is not None:
        check(len(block.strip()) >= 120, "本版看点 has real content")
        check(re.search(r"(?m)^\s*[-*]\s+\S", block) is not None, "本版看点 is a bullet list")

    # 探针口径
    block = section(text, "探针口径")
    check(block is not None, "has a 探针口径 section")
    if block is not None:
        check(re.search(r"数据来源|/api/", block) is not None, "探针口径 states the data source")
        check(re.search(r"健康|阈值", block) is not None, "探针口径 states the health rules")
        check(re.search(r"隐私|本地|保留|历史", block) is not None, "探针口径 states retention / privacy")
        check(re.search(r"实时|WS|轮询", block) is not None, "探针口径 states the live channel")

    # 安装 / 升级 / 校验
    block = section(text, "安装")
    check(block is not None, "has an 安装 (与升级) section")
    if block is not None:
        check("theme.tar.gz" in block, "安装 section names theme.tar.gz")
        check(re.search(r"上传|从 GitHub 安装", block) is not None, "安装 section says how to install")
        check("从 GitHub 更新" in block, "安装 section says how to upgrade (从 GitHub 更新)")
        check(re.search(r"sha256|校验", block) is not None, "安装 section says how to verify the archive")
    check(re.search(r"sha256sum\s+-c", text) is not None or
          ("sha256" in text and "校验" in text), "note explains sha256 verification")
    check("升级" in text, "note mentions 升级")

    # 在线演示
    check("在线演示" in text and re.search(r"probe\.umaru\.sh|monitor-themes\.pages\.dev", text) is not None,
          "note links the online demo (在线演示)")

    # 兼容
    block = section(text, "兼容")
    check(block is not None, "has a 兼容 (与降级) section")
    if block is not None:
        check(re.search(r"Monitor\s+hub", text) is not None and re.search(r"1\.\d+\.\d+", block) is not None,
              "兼容 section states the Monitor hub version requirement")
        check("WebGL" in block, "兼容 section covers WebGL / fallback")

    # 完整差异（compare 或首次版 release/tag，链接必须指向本 tag）
    urls = re.findall(r"https://github\.com/akanotanin/monitor-theme-pelagia/[^\s)>\]]+", text)
    diff_urls = [u for u in urls if tag in u and re.search(r"/(compare|releases/tag|commits)/", u)]
    check("完整差异" in text, "note has a 完整差异 label")
    check(len(diff_urls) > 0, f"完整差异 links to this tag's compare / release / commits page (tag {tag})")

    # 已知限制 / 不做
    block = section(text, "已知限制|限制|不做")
    check(block is not None, "has a 已知限制 / 不做 section")
    if block is not None:
        check(len(block.strip()) >= 30, "已知限制 / 不做 has real content")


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
            print(f"FAIL release-notes/ 下没有 x.y.z.md")
            return 1
        if version and version not in files:
            print(f"\n== current ==")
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
