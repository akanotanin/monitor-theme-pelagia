<h1 align="center">pelagia · 洄星</h1>

<p align="center"><strong>把机群做成一台会呼吸的 3D 探针：谁异常、什么原因、多严重、数据多新，首屏先看见；星球跟着机群变色。</strong></p>

<p align="center">极简探针（<a href="https://github.com/monitor-probe/monitor">Monitor</a>）第三方主题 · 纯静态单文件 · 只读 hub 公开接口 · 离线可用</p>

<p align="center">
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml"><img src="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml/badge.svg?branch=master" alt="CI"></a>
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/releases/latest"><img src="https://img.shields.io/github/v/release/akanotanin/monitor-theme-pelagia?label=release" alt="Release"></a>
  <img src="https://img.shields.io/badge/license-MIT-3b82f6" alt="MIT">
</p>

<p align="center">
  <img src="preview.png?v=3" width="880" alt="pelagia · 洄星 异常态首屏：状态台给出「2 城异常 · 3 台异常 · 7/7 在线」与最差读数，机群条列出全部节点，边缘指示指向星球背面的异常城市">
</p>

<p align="center"><sub>演示数据（匿名节点名；异常为夹具，接口/WS 与线上一致）</sub></p>

<p align="center"><strong>在线演示</strong>：<a href="https://probe.umaru.sh/">https://probe.umaru.sh/</a>（线上站点由站长手动从 GitHub 更新，可能滞后于最新 release）</p>

pelagia 先把**机群状态**放在首屏：哪座城、哪台机器异常，是丢包、延迟、离线、到期、流量还是当前高负载，数值多少，数据几秒前更新；所有机器始终在机群条里，异常城市不会因为星球转到背面而消失。点开星标、机群条或列表，就是读数、曲线与三网延迟。真实的地球与生态保留为仪表盘与气质：星标与近地探针场跟着机群健康变色，但生态不参与、也不污染探针口径。

<sub>目录：[预览](#预览) · [能做什么](#能做什么) · [探针口径](#探针口径) · [快捷键](#快捷键) · [安装](#安装) · [兼容与降级](#兼容与降级) · [开发与预览图](#开发与预览图) · [许可](#许可)</sub>

## 预览

<p align="center"><sub>演示数据（匿名节点名；异常为夹具，接口/WS 与线上一致）；点击图片可查看大图</sub></p>

| 全部正常 · 全绿对照 | 预警 · 当前异常优先 |
|:---:|:---:|
| <a href="preview-allgreen.png"><img src="preview-allgreen.png?v=1" width="420" alt="全绿对照：状态台写「全部正常 · 7/7 在线」，机群条全为健康芯片，探针事件播报「全部正常」"></a> | <a href="preview-alerts.png"><img src="preview-alerts.png?v=1" width="420" alt="预警面板：第一段是当前异常（丢包/延迟/离线等），随后是近 24 小时在线与资源、到期提醒与现场记录"></a> |

| 探针列表 · 风险排序与筛选 | 节点详情 · 读数与曲线 |
|:---:|:---:|
| <a href="preview-list.png"><img src="preview-list.png?v=3" width="420" alt="探针列表：头部汇总「共 7 台 · 7 在线 · 2 城异常（3 台）」，异常卡片带原因徽标，支持全部/只看异常筛选"></a> | <a href="preview-detail.png"><img src="preview-detail.png?v=4" width="420" alt="节点详情：九格读数、探测概览（探针在线率/延迟均值/峰值/丢包），资源与网络延迟曲线，支持 1 小时/24 小时/7 天"></a> |

| 探针场 · 丢包断裂弧 / 高延迟慢脉冲 / 离线余烬 | 无 WebGL 兜底 · 列表模式 |
|:---:|:---:|
| <a href="preview-field.png"><img src="preview-field.png?v=1" width="420" alt="B-lite 探针场：异常星标周围出现断裂光环、静电、慢脉冲环与薄雾，标签写出原因"></a> | <a href="preview-flat.png"><img src="preview-flat.png?v=1" width="420" alt="无 WebGL 时的列表模式：状态台、机群条、按风险排序的机群板、列表与预警仍然可用"></a> |

| 移动端首屏 · 异常条与机群条常驻 |
|:---:|
| <a href="preview-mobile-home.png"><img src="preview-mobile-home.png?v=1" width="220" alt="390×844 移动端首屏：状态台、异常条、可横滑的机群条与预警角标"></a> |

## 能做什么

| | 模块 | 内容 |
|:---:|---|---|
| 🛰️ | **首屏状态台** | 品牌下方先给结论：`2 城异常 · 3 台异常 · 7/7 在线`（只有注意时写 `1 城注意 · 1 台注意 · 7/7 在线`；若注意来自离线/缺口/到期/流量/当前资源，再带原因计数，如 `离线 1`、`离线/缺桶 1`），下一行是最差读数 `丢包最高 16% · 延迟最高 244 ms · 最后更新 18:09:32 · 2 秒前 · 实时推送`；全绿时写 `全部正常 · 7/7 在线` 与 `最差丢包 0.6% · 最差延迟 159 ms · 最后更新 …`。加载中写 `检测中`，断网或超 15 秒写 `数据过期 N 秒`，都不写「正常」。点状态台：有异常打开预警，否则打开探针列表。站点名进入品牌行与页签（手机在品牌下方一行）。 |
| 🧭 | **机群条与边缘指示** | 机群条始终列出每一台：异常/注意在前并写出原因（`丢包 16%`、`延迟 244 ms`、`离线`、`到期`、`流量`），健康只写城市/短名；点任一芯片定位并打开该台观测，末尾「全部 N 台」打开列表。星球背面或出画的城市在屏幕左右边缘给方向、城市、台数与原因（`Tokyo · 3 · 丢包 8.4% ↻`），点一下转过去；初始视角在 ping 就绪后先对准最差城市。移动端异常条与机群条常驻首屏。 |
| 🔔 | **预警与探针事件** | 角标 = 当前需关注台数，与状态台、预警顶部（`3 台需关注`）、列表头（`2 城异常 · 3 台异常`）同数；机群条里的异常/注意芯片就是这些台。预警第一段是「当前异常」（离线、近 1 小时丢包/延迟、到期、流量、当前资源）；随后是「近 24 小时 · 在线与资源」（排除当前未完成桶：离线缺口累计 ≥1 分钟注意 / ≥30 分钟异常；CPU 24 小时桶均值 ≥80% 1 格提示 / 2–5 格注意 / ≥6 格异常，峰值 ≥90% 连续 3 格注意 / ≥95% 连续 3 格异常；内存/磁盘 ≥90% 1–2 格注意 / ≥3 格异常）；「到期提醒」30 天内展开、其余折叠；「现场记录」只记本机。底部探针条左端的「探针事件」（手机在顶部状态台下方）只播当前异常与摘要，没有异常时才显示「全部正常」。 |
| 🗂️ | **探针列表** | `L` 或左栏/底栏「节点」打开（`Tab` 已归还浏览器焦点）。按风险排序（异常/注意在前），异常卡带原因徽标（`▲ 异常 · 丢包 16%` / `△ 注意 · …`），头部汇总 `共 7 台 · 7 在线 · 2 城异常 · 3 台异常 · 最后更新 18:09:32（2 秒前）`，筛选按钮 `全部 7` / `只看异常 3`；手机保留紧凑汇总。 |
| 📊 | **节点详情与曲线** | 九格读数 + 探测概览（探针在线率 / 延迟均值 / 延迟峰值 / 丢包）；`探针在线率` = 有上报的历史桶占比（不是“可用率”），丢包改用所选范围的 `loss` 均值（与线路 chips 同源，不再出现「丢包 0%」与线路 17% 同屏），小值显示 `<0.1%`；资源与网络延迟双页签，1 小时 / 24 小时 / 7 天，标窗口、悬停逐点；延迟阈值 180/250 ms，峰值 200/400 ms；「在星球上定位」把镜头转到该城。 |
| 🌍 | **真实地球与星标** | 40,962 格测地网格按 Natural Earth 海岸线与全球高程重塑，858 个中文地名逐格匹配（渤海、黄海、南海、台湾海峡……）。星标本体、光晕、光柱按健康着色（正常暖金 / 注意琥珀 / 异常珊瑚红 / 离线暗珊瑚 / 无数据中性灰），标签直接写原因（`Tokyo · 3 · 丢包 8.4%`）；同城多台聚合为 `Tokyo · 3`，靠近时展开成按台排列的小星标；悬停每行给延迟、丢包与 CPU。 |
| ✨ | **B-lite 探针场** | 星标近地显示层，只读健康：丢包 ≥5% → 断裂光环 + 静电；延迟 ≥250 ms → 慢脉冲环 + 薄雾；离线 → 余烬；注意 → 金环；`prefers-reduced-motion` 下静态。不写生态、存档与演化时钟，沉浸/拍照时收起。 |
| 🌱 | **活星球（生态是环境）** | 观测图层（温度/湿度/森林/积雪等）、生态干预（雨、旱、播种、林火、鹿群、狐狸、珊瑚、鱼群）、昼夜云雨与四季都保留；演化时钟退到右上 `演化 1×` 胶囊（手机在右侧下方）与生态面板（标注「仅画面」），`暂停演化` 不再停自动环绕。生态不影响探针数据，也不触发探针告警。 |
| ⚡ | **实时与降级** | `/api/ws` 每 2 秒一帧；连不上 10 秒或 15 秒无帧自动回退 5 秒轮询并重连。断网/接口报错时状态台、探针事件、列表头与页签一起写「数据过期 / 数据中断」；无 WebGL 2 自动切「列表模式」（`/api/nodes` 照常请求，状态台、机群条、机群板、列表、预警、详情与 2D 图表可用）；`prefers-reduced-motion` 暂停演化、自动环绕与轮播；不请求任何外部资源。 |

## 探针口径

下面这张表是全站唯一口径（`fleetHealth()`）：状态台、角标、预警、探针事件、列表、卡片、星标与详情都只读它；主题内「关于」与 `?` 手册里也有同一份图例。

| 项 | 口径 |
|---|---|
| 数据来源 | 只读 hub 公开接口：`/api/me`（站点名、`history_days`）、`/api/nodes`、`/api/ws`、`/api/nodes/{id}/metrics?hours=&points=&series=metrics\|ping`；不请求任何外部资源。 |
| 实时通道与新鲜度 | `/api/ws` 每 2 秒一帧；连不上 10 秒或 15 秒无帧 → 回退 5 秒轮询 `/api/nodes`，每 5 秒重连；切后台释放、回前台补拉。超过 15 秒没有新数据或接口报错 → `数据过期`（`stale`），显示最后更新时间、不再写「实时推送」；加载中写 `检测中`；线路未就绪或读取失败不显示为绿、不写「正常」。 |
| 健康判定（节点） | **异常**：离线；丢包近 1 小时均值 ≥5%（或最差线路 ≥10%）；延迟 ≥250 ms；月流量 ≥95%；到期 ≤7 天；CPU 当前 ≥95%；内存/磁盘当前 ≥95%。**注意**：丢包均值 >1%（或最差线路 ≥5%）；延迟 ≥180 ms；月流量 ≥80%；到期 ≤30 天；内存/磁盘当前 ≥90%。**检测中 / 数据不足**：在线但 `series=ping` 尚未返回或读取失败。**正常**：在线、线路就绪且无上述原因。 |
| 聚合与展示 | 丢包取近 1 小时（每格 6 分钟）各运营商丢包率的均值，最差线路兜底（`丢包 16%（最差 联通 26%）`）；延迟取各探测任务最新一次有效延迟的均值；城市与星标取成员**最严重**状态，不被平均稀释；`探针在线率` = 详情所选范围里有上报的历史桶占比；峰值 200/400 ms 只用于详情。`正常` 只在全站无原因且数据新鲜时出现。 |
| 预警与事件 | 角标 = 当前异常 + 注意的台数（`attention`）；预警顺序：当前异常（离线、近 1 小时丢包/延迟、到期、流量、当前资源）→ 近 24 小时 · 在线与资源（离线缺口累计 ≥1 分钟注意 / ≥30 分钟异常；CPU 24 小时桶均值 ≥80% 1 格提示 / 2–5 格注意 / ≥6 格异常，峰值 ≥90% 连续 3 格注意 / ≥95% 连续 3 格异常；内存/磁盘 ≥90% 1–2 格注意 / ≥3 格异常；均排除当前未完成桶）→ 到期提醒（≤30 天展开）→ 现场记录；探针事件只播当前异常与摘要，末尾「全部正常」仅在全绿且新鲜时出现。 |
| 历史与保留 | 1 小时 / 24 小时 / 7 天；24 小时每格 6 分钟；上限由 hub `history_days` 决定（线上 30 天）。 |
| 本地存储与隐私 | 仅两个 key：`pelagia:site_name`（站点名缓存）、`pelagia:ops:v1`（本浏览器观察到的掉线/恢复现场，最多 40 条）；其余不落盘、不上传；只读公开接口，无外部请求。 |
| 浏览器与降级 | 需要支持 WebGL 2 的浏览器并开启硬件加速；不支持时自动进入「列表模式」（无 3D 星球，探针数据与界面照常）；`prefers-reduced-motion` 暂停演化、自动环绕、探针事件轮播与探针场动效，数据仍实时刷新。 |

## 快捷键

| 按键 | 作用 |
|---|---|
| <kbd>L</kbd> 或左栏/底栏「节点」、机群条「全部 N 台」 | 开关探针列表；详情里按 <kbd>Esc</kbd> 返回列表 |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> <kbd>5</kbd> | 节点（未选中→探针列表；已选中→原位观测）／图层／生态／预警／关于 |
| <kbd>Esc</kbd> | 关闭面板／返回列表；无面板时回到星球自然原貌 |
| <kbd>空格</kbd> | 暂停或继续星球演化（只影响生态与画面，不影响探针数据；不再停自动环绕） |
| <kbd>R</kbd> <kbd>A</kbd> <kbd>T</kbd> | 回到轨道／自动环绕／切换斜视 |
| <kbd>+</kbd> <kbd>−</kbd> <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | 缩放／旋转 |
| <kbd>P</kbd> <kbd>H</kbd> <kbd>F</kbd> <kbd>M</kbd> | 无界面照片／沉浸观赏／全屏／声音 |
| <kbd>?</kbd> | 打开帮助手册 |
| <kbd>Tab</kbd> | 在页面控件间移动焦点（状态台、机群条、卡片、按钮…）；**不再**打开探针列表（1.0.x 里 `Tab` 开列表，1.1.0 起改按 <kbd>L</kbd>） |

## 安装

### 新装：上传主题包

1. 从 [Releases](https://github.com/akanotanin/monitor-theme-pelagia/releases/latest) 下载 `theme.tar.gz`（可同时下载 `theme.tar.gz.sha256`）。
2. 在 Monitor 后台「主题」页上传。
3. 校验（可选）：两个文件放同一目录，执行 `sha256sum -c theme.tar.gz.sha256`；GitHub Release 资产页也直接显示 `sha256:`。

### 新装：从 GitHub 安装（hub 1.3.2+）

在「主题 → 从 GitHub 安装」填入 `https://github.com/akanotanin/monitor-theme-pelagia`，hub 会取最新正式 release 里的 `theme.tar.gz`。

### 升级

- 已装 1.0.x：主题卡片点「从 GitHub 更新」，或手动上传新的 `theme.tar.gz`。
- 「从 GitHub 更新」只认 release 里的 `theme.tar.gz`；本仓库只发布这一个包和它的 `.sha256`，没有版本化副本。
- **1.1.0 键位变化**：`Tab` 归还浏览器焦点，列表改按 `L` 或点左栏/底栏「节点」/ 机群条「全部 N 台」；`1–5` 顺序与映射不变，其余键位不变。旧预览图缓存已通过 `?v=` 失效，不用清缓存。

**主题设置**：没有设置项。本主题不声明任何配置，后台主题卡片上没有「主题设置」入口；站点名跟随 hub 的站点设置并显示在品牌行与页签，主题图标固定。

## 兼容与降级

- **Hub 版本**：需要 **Monitor hub 1.3.2+**（`/api/me` 的 `history_days`、`/api/nodes` 的 `public_remark`、`/api/nodes/{id}/metrics?series=ping` 与「从 GitHub 安装/更新」自 1.3.2 起；`expires_in` 自 1.3.0 起）。`last_seen_ago`（1.4.0）与 `traffic_base`（1.6.0）缺失时自动回退：离线不写「上次上报 N 前」，流量按 1024 进制；`/api/ws` 不可用（如匿名连接被限流返回 503）时自动回退 5 秒轮询，状态台显示「轮询」。**完整字段建议 1.6+**；线上 1.6.x 实测；旧 hub 未逐版回归。
- **旧字段与冷启动**：`expires_in` 缺失时不显示到期；`series=ping` 未返回时状态台写「检测中」、星标中性灰，不写「正常」；线路读取失败写「数据不足 / 线路读取失败」，不误报；历史接口失败时预警可重试，其它指标照常。
- **浏览器**：需要 WebGL 2 并开启硬件加速。不支持 WebGL 2 时自动进入「列表模式」：状态台、机群条、机群板、探针列表、预警、详情与 2D 图表都可用（`/api/nodes` 照常请求），只隐藏 3D 星球；不会只剩一句提示。
- **减弱动效**：`prefers-reduced-motion` 时暂停星球演化、自动环绕、探针事件轮播与探针场动效，数据仍实时刷新；`空格` / `A` 可手动恢复演化 / 环绕。
- **沉浸与拍照**：隐藏探针层与标签，只留星球；退出恢复。
- **已知限制 / 不做**：不做 B-full 生态耦合（1.2 评估）；不做跨城链路；不做 30+ 台大机群折叠/虚拟化；不做历史异常时间线；不做访客「探针层」开关；不做自动巡异常；不做 `?lite`/Save-Data；不做主题设置项。

## 开发与预览图

- **目录**：`src/`（`probe.js`、`probe.css`、`build.py`）、`assets/`（`base.html`、地球高程/地名/国旗/地理数据）、`tools/`（`verify.py`、`pack.py`、`verify_release_notes.py`、`make_previews.py` 及数据生成脚本）、`release-notes/`、`dist/index.html`（构建产物）、`release/`（打包产物）。
- **构建与校验**：

  ```bash
  python3 src/build.py          # 生成单文件 dist/index.html
  python3 tools/verify.py       # 静态门禁：口径文案、preview.png 尺寸、包成员、无外部请求…
  python3 tools/pack.py         # release/theme.tar.gz + .sha256（固定 mtime/uid/gid，可复现）
  python3 tools/verify_release_notes.py --all
  ```

  可复现打包：连跑两次 `python3 tools/pack.py`，两次 `sha256sum release/theme.tar.gz` 应相同（CI 与 release workflow 都会校验）。
- **预览图**：原始截图不进仓库，放 `preview-src/`（已 gitignore；命名见 `python3 tools/make_previews.py --list`）。`python3 tools/make_previews.py --src preview-src` 导出：`preview.png` 1600×900 PNG-8（256 色 + optimize，hub 卡片 16:9、主题列表缩略图与 README 首图，≤ 550 KiB）、`preview-*.png` 1440×900 PNG-8、`preview-mobile-*.png` 480 宽；README 图合计 ≤ 2.5 MiB。`--check` 只审计已提交图片的尺寸与预算，`--extra` 加可选图，`--only` 单张导出，`--out` 试跑到临时目录。16:9 源图直接缩放；更宽的源图裁左右（两侧各留约 5% 安全区）；更高的源图不裁底（保留状态台与机群条），用模糊延展补边——hero 仍建议原生 1600×900 拍摄。换图后把 README 里对应 `?v=N` 全部 +1，并让 `tools/verify.py` 的 `preview.png` 尺寸断言与 1600×900 一致。
- **体积**：主题包只含单文件主题 + `preview.png`（`dist/index.html` 占大头）；1.1.0 把 `preview.png` 从 4.7 MiB 压到 550 KiB 以内，整包以当前 release 为准（1.1.0 约 1.2 MB，1,252,880 字节）。发布资产只有 `theme.tar.gz` 与 `theme.tar.gz.sha256`；`python3 tools/pack.py --versioned` 可在本地额外生成 `monitor-theme-pelagia-<version>.tar.gz` 归档副本（不发布）。
- **发布说明**：`release-notes/<tag>.md` 随 tag 入仓；`release.yml` 用 `--notes-file` 发布（缺稿或缺段直接失败），标题 `pelagia <tag> · 洄星`。流程与缺稿兜底见 [release-notes/README.md](release-notes/README.md)。

## 许可

MIT。内嵌的 three.js、地形／地理数据与国旗图标来源见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
