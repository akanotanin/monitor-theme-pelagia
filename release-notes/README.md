# 发布说明

每个版本一份 `release-notes/<tag>.md`，与 tag 一起提交。`.github/workflows/release.yml`
发布时读这份文件（`gh release create --title "pelagia ${TAG} · 洄星" --notes-file …`），
**不再用 `--generate-notes`**；缺稿会直接失败，不会把一行 compare 链接顶到 Latest。

## 结构（7 段，顺序即优先级）

1. **一句话**：引用块，探针视角的「谁、在哪、看见什么」，≤40 字。
2. **定位 + 首次来**：`pelagia · 洄星` 是什么（1 句）+ 在线演示 + 安装 + 探针口径锚点。
3. **`## 本版看点`**：探针判读/告警 → 读数与曲线 → 地球/生态（各 1 句）→ 文档/工程；每条带阈值/行为。
4. **`## 探针口径`**（每版都写，即使不变）：数据来源 / 实时通道 / 健康判定 / 事件与预警 / 历史与隐私。
5. **`## 安装与升级`**：上传 `theme.tar.gz` / 从 GitHub 安装 / 从 GitHub 更新 / `sha256sum -c`。
6. **`## 兼容与降级`**：hub 版本、旧字段回退、WebGL 2 与降级、reduced-motion。
7. **`## 完整差异`**（`…/compare/<prev>...<TAG>`；首个版本用 `…/releases/tag/<TAG>`）+ **`## 已知限制 / 不做`** + `<details>`（只放工程细节，不放探针阈值）。

## 打 tag 前

1. `theme.json` 的 `version` 已 bump，与准备打的 tag 一致。
2. 写好 `release-notes/<version>.md`；本地跑：
   ```bash
   python3 tools/verify_release_notes.py --all
   python3 src/build.py && python3 tools/verify.py && python3 tools/pack.py
   # 再打一次包，确认 sha256 相同
   python3 tools/pack.py >/dev/null && sha256sum release/theme.tar.gz
   ```
3. `preview.png` 与 README 图已用 `tools/make_previews.py` 导出、`?v=` 已 bump、`tools/verify.py` 的尺寸断言与 `preview.png` 一致。
4. 用真实 hub 测一次安装/更新；确认线上数据下首屏文案与截图一致。

## 打 tag 后

1. `gh release view <TAG>` 核对标题（`pelagia <TAG> · 洄星`）、正文（不是 `Full Changelog` 单行）、资产（只有 `theme.tar.gz` 与 `theme.tar.gz.sha256`）。
2. 核对 `sha256sum -c theme.tar.gz.sha256` 与 GitHub 资产页显示的 `sha256:` 一致。
3. 用 hub 点「从 GitHub 更新」实测；已收录主题列表时等每日 20:00 UTC 构建，核对 `https://pelagia.monitor-themes.pages.dev`。

## 缺稿兜底（可选，默认不用）

`release.yml` 的「解析发布说明」步骤默认缺稿即失败。若想像 commander 那样用 `git log` + compare 兜底，
把该步骤中 `if [[ -z "$notes" ]]` 分支换成下面这段（`fetch-depth: 0` 已具备；`fallback=1` 会让后面的
「校验发布说明」步骤自动跳过，因为兜底文本没有探针口径/兼容/安装段）：

```bash
if [[ -z "$notes" ]]; then
  prev="$(git describe --tags --abbrev=0 "${TAG}^" 2>/dev/null || true)"
  {
    echo "## 变更"
    echo
    if [[ -n "$prev" ]]; then
      git log --pretty='- %s（%h）' "${prev}..${TAG}"
      echo
      echo "**完整差异**：https://github.com/${GITHUB_REPOSITORY}/compare/${prev}...${TAG}"
    else
      git log --pretty='- %s（%h）' -20 "${TAG}"
    fi
  } > release-notes.md
  notes=release-notes.md
  echo "fallback=1" >> "$GITHUB_OUTPUT"
fi
```

兜底文本远好于一行 compare 链接，但会缺探针口径/兼容/安装段；因此推荐仍保持「缺稿即失败」。

## 归档说明

- `1.0.0.md`、`1.0.1.md` 是把原 `build/release-notes-*.md` 归档并轻量重写后的版本（保留事实、补齐
  探针口径/兼容/安装/校验/在线演示/完整差异/已知限制），可用于 `gh release edit` 同步 Releases 页的旧正文：
  ```bash
  gh release edit 1.0.1 --title "pelagia 1.0.1 · 洄星" --notes-file release-notes/1.0.1.md
  gh release edit 1.0.0 --title "pelagia 1.0.0 · 洄星" --notes-file release-notes/1.0.0.md
  ```
  只改标题与正文，不动 tag 与资产，不影响已装站点的更新与校验。
