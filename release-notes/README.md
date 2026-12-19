# 发布说明

每个版本一份 `release-notes/<tag>.md`，与 tag 一起入仓。`.github/workflows/release.yml`
发布时读取它（`gh release create --title "pelagia ${TAG} · 洄星" --notes-file …`），
缺稿会直接失败，不会把一行 compare 链接顶到 Latest。

## 写法

- 第一行是描述性的 `## 标题`：这个版本对使用者的最大变化；版本号只放在 Release 标题。
- 下面每条 `- ` 一行，只写比上一版改了什么、对访客有什么可感知的影响。
  补丁版 1–3 条，大版本 6–8 条；不写排查过程、门禁计数与内部实现细节。
- 末尾一条 `---` 和一行 `**升级**：`（首个版本用 `**安装**：`）。
- 不写 `###` 小节、`<details>` 折叠、Assets 清单与 Full Changelog。
- 不写外部演示链接或任何私有站点地址。

## 打 tag 前

1. `theme.json` 的 `version` 与准备打的 tag 一致。
2. 写好 `release-notes/<version>.md`，本地跑：

   ```bash
   python3 tools/verify_release_notes.py --all
   python3 src/build.py && python3 tools/verify.py && python3 tools/pack.py
   python3 tools/pack.py >/dev/null && sha256sum release/theme.tar.gz
   ```

3. 预览图用 `tools/make_previews.py` 导出，README 里的 `?v=` 同步 +1。

## 打 tag 后

1. `gh release view <TAG>` 核对标题、正文与资产（只有 `theme.tar.gz` 与 `theme.tar.gz.sha256`）。
2. 核对 `sha256sum -c theme.tar.gz.sha256` 与 GitHub 资产页显示的 `sha256:` 一致。
3. 用 hub 的「从 GitHub 更新」实测一次。
