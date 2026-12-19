"""Export release screenshots (raw captures) into the README / hub-card images.

Raw captures are NOT committed (they are large): put them in `preview-src/`
(gitignored) or pass `--src DIR`. Expected file names, matching what lead/QA
selects into the 1.1.0 screenshot set:

  hero-1600x900.png        anomaly first screen, native 16:9   -> preview.png
  allgreen-1440x900.png    all-green contrast shot             -> preview-allgreen.png
  alerts-1440x900.png      alerts panel                        -> preview-alerts.png
  list-1440x900.png        probe list                          -> preview-list.png
  detail-1440x900.png      node detail / curves                -> preview-detail.png
  field-1440x900.png       B-lite probe field close-up        -> preview-field.png
  flat-1440x900.png        no-WebGL list fallback             -> preview-flat.png
  mobile-home-390x844.png  mobile first screen                 -> preview-mobile-home.png
  mobile-list-390x844.png  mobile list (extra)                 -> preview-mobile-list.png

Outputs (repo root, or `--out DIR` for a trial run):
  preview.png            1600x900 PNG-8 (256 colors, optimize)  hub card 16:9, theme gallery, README hero
  preview-*.png          1440x900 PNG-8                         README gallery (desktop)
  preview-mobile-*.png   480px wide PNG-8                      README gallery (phone)

Budgets (enforced; see --check):
  preview.png            <= 550 KiB   (the only image packed into theme.tar.gz)
  all README images      <= 2.5 MiB   (hero included; the rest are not packed)

Usage:
  python3 tools/make_previews.py --src preview-src                 # default set (hero, allgreen, alerts, list, detail, field, flat, mobile-home)
  python3 tools/make_previews.py --src preview-src --extra         # + mobile-list
  python3 tools/make_previews.py --src preview-src --only preview.png
  python3 tools/make_previews.py --check                           # audit committed images, no sources needed
  python3 tools/make_previews.py --check --extra                   # audit optional ones too
  python3 tools/make_previews.py --src preview-src --out build/preview-out  # trial run, repo untouched
  python3 tools/make_previews.py --list                            # print the job table

Framing rules (the screenshot must not lose its status bar / fleet rail):
  * aspect matches target (<= 0.5% off)  -> plain LANCZOS resize.
  * source wider than target             -> crop the sides (keep full height). The hero and desktop
                                            shots keep left/right ~5% free as a dual 16:9 / 16:10 safe area.
  * source taller than target            -> never crop the bottom: scale to fit height and fill the
                                            sides with a blurred cover of the same shot. Native 16:9
                                            captures are still preferred for the hero.
  * "480w" targets (phones)              -> resize to width 480, height follows the source aspect.

PNG-8 encoding: 256-color median-cut palette, Floyd-Steinberg dithering, zlib optimize. Checked
against FASTOCTREE / MAXCOVERAGE and JPEG on real captures: median-cut keeps text sharp and avoids
the banding/blocking the other two show in the dark sky, at roughly the same size.

After replacing images: bump every `?v=N` in README.md and keep `tools/verify.py`'s preview.png
dimension assertion (1600x900) in sync.
"""
from __future__ import annotations

import argparse
import io
import sys
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = ROOT / "preview-src"

PREVIEW_BUDGET = 550 * 1024          # 563,200 B: preview.png (hub card + gallery + README hero)
README_TOTAL_BUDGET = int(2.5 * 1024 * 1024)  # 2,621,440 B: all README images, hero included
DESKTOP_BUDGET = 480 * 1024
MOBILE_BUDGET = 300 * 1024
PNG8_COLORS = 256
JPEG_QUALITY = 88


@dataclass(frozen=True)
class Job:
    out: str                       # file in the repo root
    src: str                       # raw capture in --src
    size: tuple[int, int] | tuple[str, int]  # (w, h) exact, or ("w", 480) width-only
    role: str = "readme"           # "hero" | "readme"
    budget: int = DESKTOP_BUDGET
    default: bool = True           # part of the default set / counted in the README budget
    fit: str = "auto"              # auto | crop | pad  (only matters when the source aspect differs)
    anchor: str = "center"         # center | left | right (crop) / top | bottom (vertical crop)
    fmt: str = "png8"              # png8 | jpeg
    note: str = ""


JOBS: list[Job] = [
    Job("preview.png", "hero-1600x900.png", (1600, 900), "hero", PREVIEW_BUDGET, True,
        note="异常态首屏 · hub 卡片 16:9 + README 首图"),
    Job("preview-allgreen.png", "allgreen-1440x900.png", (1440, 900), "readme", DESKTOP_BUDGET, True,
        note="全绿对照"),
    Job("preview-alerts.png", "alerts-1440x900.png", (1440, 900), "readme", DESKTOP_BUDGET, True,
        note="预警面板"),
    Job("preview-list.png", "list-1440x900.png", (1440, 900), "readme", DESKTOP_BUDGET, True,
        note="探针列表"),
    Job("preview-field.png", "field-1440x900.png", (1440, 900), "readme", DESKTOP_BUDGET, True,
        note="B-lite 探针场特写"),
    Job("preview-flat.png", "flat-1440x900.png", (1440, 900), "readme", DESKTOP_BUDGET, True,
        note="无 WebGL 列表兜底"),
    Job("preview-mobile-home.png", "mobile-home-390x844.png", ("w", 480), "readme", MOBILE_BUDGET, True,
        note="移动端首屏"),
    Job("preview-detail.png", "detail-1440x900.png", (1440, 900), "readme", DESKTOP_BUDGET, True,
        note="节点详情 / 读数与曲线"),
    Job("preview-mobile-list.png", "mobile-list-390x844.png", ("w", 480), "readme", MOBILE_BUDGET, False,
        note="移动端列表（--extra）"),
]
JOBS_BY_OUT = {j.out: j for j in JOBS}


def open_rgb(path: Path) -> Image.Image:
    im = Image.open(path)
    if im.mode in ("RGBA", "LA", "P"):
        try:
            rgba = im.convert("RGBA")
        except Exception:
            return im.convert("RGB")
        bg = Image.new("RGB", rgba.size, (7, 10, 18))
        bg.paste(rgba, mask=rgba.getchannel("A"))
        return bg
    return im.convert("RGB")


def blurred_pad(img: Image.Image, w: int, h: int) -> Image.Image:
    """Fit img inside w x h and fill the side bands with a blurred cover of itself."""
    sw, sh = img.size
    # cover background: scale up until both dimensions cover the canvas, crop centre, blur, dim
    scale = max(w / sw, h / sh)
    bg = img.resize((round(sw * scale), round(sh * scale)), Image.LANCZOS)
    x = (bg.width - w) // 2
    y = (bg.height - h) // 2
    bg = bg.crop((x, y, x + w, y + h)).filter(ImageFilter.GaussianBlur(max(16, w // 60)))
    bg = ImageEnhance.Brightness(bg).enhance(0.55)
    fw = round(sw * h / sh)
    fg = img.resize((fw, h), Image.LANCZOS)
    canvas = bg.copy()
    canvas.paste(fg, ((w - fw) // 2, 0))
    return canvas


def frame(img: Image.Image, job: Job) -> tuple[Image.Image, str]:
    """Resize / crop / pad the raw capture to the job's target, keeping the status bar intact."""
    if job.size[0] == "w":
        w = int(job.size[1])
        h = round(img.height * w / img.width)
        return img.resize((w, h), Image.LANCZOS), f"resize {img.width}x{img.height} -> {w}x{h}"

    tw, th = int(job.size[0]), int(job.size[1])
    sw, sh = img.size
    src_ar, tgt_ar = sw / sh, tw / th
    if abs(src_ar - tgt_ar) / tgt_ar <= 0.005:
        return img.resize((tw, th), Image.LANCZOS), f"resize {sw}x{sh} -> {tw}x{th}"

    if job.fit == "pad" or (job.fit == "auto" and src_ar < tgt_ar):
        # Taller than the target: never crop — the status bar / fleet rail live at the bottom.
        return blurred_pad(img, tw, th), f"pad(blur) {sw}x{sh} -> {tw}x{th} (source shorter than target ratio; prefer a native capture)"

    # Wider than the target, or explicit fit="crop": crop the overflowing axis.
    if src_ar > tgt_ar:
        nw = round(sh * tgt_ar)
        x = 0 if job.anchor == "left" else sw - nw if job.anchor == "right" else (sw - nw) // 2
        return img.crop((x, 0, x + nw, sh)).resize((tw, th), Image.LANCZOS), f"crop-sides({job.anchor}) {sw}x{sh} -> {tw}x{th}"
    nh = round(sw / tgt_ar)
    y = 0 if job.anchor == "top" else sh - nh if job.anchor == "bottom" else (sh - nh) // 2
    return img.crop((0, y, sw, y + nh)).resize((tw, th), Image.LANCZOS), f"crop-vertical({job.anchor}) {sw}x{sh} -> {tw}x{th}"


def encode(img: Image.Image, fmt: str) -> bytes:
    buf = io.BytesIO()
    if fmt == "jpeg":
        img.save(buf, "JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True, subsampling=1)
    else:
        # PNG-8: 256-color median-cut palette + FS dither + zlib optimize.
        pal = img.quantize(colors=PNG8_COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
        pal.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def select_jobs(only: str | None, extra: bool) -> list[Job]:
    if only:
        wanted = [s.strip() for s in only.split(",") if s.strip()]
        unknown = [w for w in wanted if w not in JOBS_BY_OUT]
        if unknown:
            raise SystemExit(f"未知的输出名：{', '.join(unknown)}；可选：{', '.join(JOBS_BY_OUT)}")
        return [JOBS_BY_OUT[w] for w in wanted]
    return [j for j in JOBS if j.default or extra]


def human(n: int) -> str:
    return f"{n / 1024:.1f} KiB" if n < 1024 * 1024 else f"{n / 1048576:.2f} MiB"


def image_size(path: Path) -> tuple[int, int, str]:
    with Image.open(path) as im:
        return im.width, im.height, im.format or "?"


def cmd_check(jobs: list[Job], out_dir: Path) -> int:
    total = 0
    failures = 0
    print("图片预算检查（--check）")
    for job in jobs:
        p = out_dir / job.out
        if not p.exists():
            print(f"FAIL {job.out}: 缺失")
            failures += 1
            continue
        size = p.stat().st_size
        w, h, fmt = image_size(p)
        problems = []
        if job.size[0] == "w":
            if w != int(job.size[1]):
                problems.append(f"宽应为 {job.size[1]}，实为 {w}")
        elif (w, h) != (int(job.size[0]), int(job.size[1])):
            problems.append(f"尺寸应为 {job.size[0]}x{job.size[1]}，实为 {w}x{h}")
        if p.suffix.lower() == ".png" and fmt != "PNG":
            problems.append("不是 PNG")
        if size > job.budget:
            problems.append(f"{human(size)} 超出单图预算 {human(job.budget)}")
        total += size
        status = "FAIL" if problems else "ok  "
        if problems:
            failures += 1
        print(f"{status} {job.out:26s} {w}x{h} {human(size):>9s} / {human(job.budget)}  {('；'.join(problems)) or job.note}")
    print(f"README 图合计：{human(total)} / {human(README_TOTAL_BUDGET)}")
    if total > README_TOTAL_BUDGET:
        print(f"FAIL README 图合计超出预算 {human(total - README_TOTAL_BUDGET)}")
        failures += 1
    print()
    if failures:
        print(f"{failures} FAIL")
        return 1
    print("ALL OK")
    return 0


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(
        description="把原始截图导出为 README / hub 卡片用的 PNG-8 发布图",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--src", default=str(DEFAULT_SRC), help="原始截图目录（默认 preview-src/）")
    parser.add_argument("--out", default=str(ROOT), help="输出目录（默认仓库根；试跑可指到临时目录）")
    parser.add_argument("--only", help="只处理这些输出，逗号分隔（如 preview.png,preview-list.png）")
    parser.add_argument("--extra", action="store_true", help="同时处理默认清单之外的可选图（mobile-list）")
    parser.add_argument("--check", action="store_true", help="只检查已输出图片的尺寸与预算，不需要原图")
    parser.add_argument("--list", action="store_true", help="列出任务表")
    parser.add_argument("--allow-missing", action="store_true", help="缺原图时跳过且不报错（默认缺图退出码 2）")
    args = parser.parse_args()

    src_dir = Path(args.src)
    out_dir = Path(args.out)

    if args.list:
        for j in JOBS:
            target = f"{j.size[0]}x{j.size[1]}" if j.size[0] != "w" else f"{j.size[1]}w"
            print(f"{j.out:26s} <- {j.src:26s} {target:10s} {'默认' if j.default else '可选'}  {j.note}")
        return 0

    jobs = select_jobs(args.only, args.extra)
    if args.check:
        return cmd_check(jobs, out_dir)

    out_dir.mkdir(parents=True, exist_ok=True)
    made: list[tuple[Job, int]] = []
    missing: list[Job] = []
    over: list[str] = []
    print(f"原图目录：{src_dir}")
    print(f"输出目录：{out_dir}\n")
    for job in jobs:
        src = src_dir / job.src
        if not src.exists():
            missing.append(job)
            print(f"跳过（没有原图） {job.out:26s} <- {job.src}")
            continue
        img = open_rgb(src)
        framed, how = frame(img, job)
        data = encode(framed, job.fmt)
        dst = out_dir / job.out
        dst.write_bytes(data)
        note = ""
        if len(data) > job.budget:
            over.append(f"{job.out}: {human(len(data))} > 单图预算 {human(job.budget)}")
            note = f"  !! 超出单图预算 {human(job.budget)}"
        made.append((job, len(data)))
        print(f"ok   {job.out:26s} {framed.width}x{framed.height} {human(len(data)):>9s}  [{how}]{note}")

    total = sum(n for _, n in made)
    readme_total = sum(n for j, n in made if j.role in ("hero", "readme"))
    print(f"\n本次生成 {len(made)} 张；README 图合计 {human(readme_total)} / {human(README_TOTAL_BUDGET)}")
    if readme_total > README_TOTAL_BUDGET:
        over.append(f"README 图合计 {human(readme_total)} > 预算 {human(README_TOTAL_BUDGET)}（可减少图片或调低尺寸）")
    for msg in over:
        print(f"FAIL {msg}")

    if missing and not args.allow_missing:
        print(f"\n缺 {len(missing)} 张原图：{', '.join(j.src for j in missing)}")
        print("把选定的截图放进 --src 目录（默认 preview-src/），或加 --allow-missing 只生成已有的。")
    if over:
        return 1
    if missing and not args.allow_missing:
        return 2
    if not made and not missing:
        return 1
    print("\n提醒：换图后把 README.md 里对应的 ?v=N 全部 +1；preview.png 为 1600x900 时让 tools/verify.py 的尺寸断言一致。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
