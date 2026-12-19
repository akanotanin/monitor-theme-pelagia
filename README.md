<h1 align="center">pelagia · 洄星</h1>

<p align="center"><strong>把机群做成一台会呼吸的 3D 探针：谁异常、什么原因、多严重、数据多新，首屏先看见。</strong></p>

<p align="center">极简探针（<a href="https://github.com/monitor-probe/monitor">Monitor</a>）第三方主题 · 纯静态单文件 · 只读 hub 公开接口 · 离线可用</p>

<p align="center">
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml"><img src="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml/badge.svg?branch=master" alt="CI"></a>
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/releases/latest"><img src="https://img.shields.io/github/v/release/akanotanin/monitor-theme-pelagia?label=release" alt="Release"></a>
  <img src="https://img.shields.io/badge/license-MIT-3b82f6" alt="MIT">
</p>

<p align="center">
  <img src="preview.png?v=4" width="880" alt="pelagia · 洄星首屏：状态台显示「2 城异常 · 3 台异常 · 7/7 在线」，机群条列出全部节点">
</p>

<p align="center"><sub>演示数据：匿名节点名与合成指标，异常为夹具。</sub></p>

pelagia 先把**机群状态**放在首屏：哪座城、哪台机器异常，是丢包、延迟、离线、到期、流量还是当前高负载，数值多少，数据几秒前更新；所有机器都在机群条里，异常城市不会因为星球转到背面而消失。点开星标、机群条或列表，就是读数、曲线与三网延迟。真实地球与生态是仪表盘与气质：星标与近地探针场跟着健康变色，生态不参与、也不污染探针口径。

## 预览

| 全部正常 | 预警 |
|:---:|:---:|
| <a href="preview-allgreen.png"><img src="preview-allgreen.png?v=2" width="420" alt="全部正常：状态台写「全部正常 · 7/7 在线」"></a> | <a href="preview-alerts.png"><img src="preview-alerts.png?v=2" width="420" alt="预警面板：当前异常、近 24 小时在线与资源、到期提醒、现场记录"></a> |

| 探针列表 | 节点详情 |
|:---:|:---:|
| <a href="preview-list.png"><img src="preview-list.png?v=4" width="420" alt="探针列表：按风险排序，异常卡片带原因徽标，可只看异常"></a> | <a href="preview-detail.png"><img src="preview-detail.png?v=5" width="420" alt="节点详情：九格读数、探测概览与资源曲线"></a> |

| 探针场 | 无 WebGL 列表模式 |
|:---:|:---:|
| <a href="preview-field.png"><img src="preview-field.png?v=2" width="420" alt="B-lite 探针场：东京近地视图里的星标与标签"></a> | <a href="preview-flat.png"><img src="preview-flat.png?v=2" width="420" alt="无 WebGL 2 时的列表模式：机群状态与节点卡片照常可用"></a> |

| 移动端首屏 |
|:---:|
| <a href="preview-mobile-home.png"><img src="preview-mobile-home.png?v=2" width="220" alt="390×844 移动端首屏：状态台、异常条、机群条与预警角标"></a> |

## 功能

- **首屏状态台** — 直接给结论：`2 城异常 · 3 台异常 · 7/7 在线` 与最差读数（丢包、延迟、最后更新、实时推送 / 轮询）；全绿才写「全部正常」，加载写「检测中」，断网或超 15 秒写「数据过期」。点状态台：有异常打开预警，否则打开探针列表。
- **机群条与边缘指示** — 所有节点常驻机群条，异常 / 注意优先并写出原因（离线 → 丢包 → 延迟 → 到期 → 流量）；芯片悬停提示带延迟、丢包与 CPU，桌面可用滚轮横向滑动。星球背面的异常城市在屏幕左右边缘显示方向、城市、台数与原因，点一下转过去；边缘指示自动避让侧栏、工具栏、机群条与可见标签。少城时正常的出画城市也留安静指示；城市多（>8 城）时只留异常 / 注意，正常的出画城市由机群条与列表承载，避免堆叠遮挡。
- **预警与探针事件** — 当前异常优先；其后是排除未完成桶的近 24 小时在线与资源、到期提醒与现场记录；探针事件只播当前异常与摘要，没有异常时才显示「全部正常」。
- **探针列表** — 按风险排序，异常卡带原因徽标，可「只看异常」；`L` 或左栏 / 底栏「节点」打开。
- **节点详情** — 九格读数与探测概览，资源与网络延迟双页签，1 小时 / 24 小时 / 7 天曲线，悬停逐点；「在星球上定位」把镜头转到该城。
- **真实地球与星标** — 40,962 格测地网格，858 个中文地名；星标、光晕与标签按健康着色（正常暖金 / 注意琥珀 / 异常珊瑚红 / 离线暗珊瑚 / 无数据中性灰）；同城多台聚合，靠近时展开。
- **大机群与边界节点** — 30 台 / 28 城下：机群条横向滚动，手机上保持单行可横滑（不再铺满星球）；同城聚合与中文城市标签（中文节点名配香港 / 东京，英文名保持英文）。刚连上未上报显示「等待首次上报」，未分配探测线路显示「未分配探测」，不限流量只显示用量不显示百分比；超长节点名在卡片与标题处截断、在城市 / 节点面板与详情里换行。
- **B-lite 探针场** — 丢包 ≥5% 断裂光环 + 静电；延迟 ≥250 ms 慢脉冲环 + 薄雾；离线余烬；注意金环。只做显示层，不影响探针口径。
- **活星球生态** — 观测图层、生态干预、昼夜云雨与四季保留；演化时钟独立为右上 `演化 1×` 胶囊，暂停演化不再停自动环绕。
- **实时与降级** — `/api/ws` 每 2 秒一帧，连不上 10 秒或 15 秒无帧回退 5 秒轮询并重连；无 WebGL 2 自动进入「列表模式」；`prefers-reduced-motion` 暂停动效；不请求任何外部资源。

## 探针口径

全站唯一口径（`fleetHealth()`）：状态台、角标、预警、探针事件、列表、卡片、星标与详情都只读它；主题内「关于」与 `?` 手册里也有同一份图例。

| 项 | 口径 |
|---|---|
| 数据来源 | 只读 hub 公开接口：`/api/me`、`/api/nodes`、`/api/ws`、`/api/nodes/{id}/metrics?hours=&points=&series=metrics\|ping`；不请求任何外部资源。 |
| 实时与新鲜度 | `/api/ws` 每 2 秒一帧；连不上 10 秒或 15 秒无帧回退 5 秒轮询并重连。超过 15 秒无新数据或接口报错 → `数据过期`；加载中 `检测中`；线路未就绪不写「正常」。 |
| 异常 | 离线；丢包近 1 小时均值 ≥5%（或最差线路 ≥10%）；延迟 ≥250 ms；月流量 ≥95%；到期 ≤7 天；CPU / 内存 / 磁盘当前 ≥95%。 |
| 注意 | 丢包均值 >1%（或最差线路 ≥5%）；延迟 ≥180 ms；月流量 ≥80%；到期 ≤30 天；内存 / 磁盘当前 ≥90%。 |
| 正常 / 检测中 | 正常：在线、线路就绪且无上述原因。刚连上还没首次上报（无 `metrics`）与未分配探测线路仍算在线，只显示「等待首次上报」/「未分配探测」，不误报成检测中或异常；检测中：在线但 `series=ping` 尚未返回，读取失败：`series=ping` 请求失败。 |
| 聚合 | 丢包取近 1 小时各运营商均值，最差线路兜底；延迟取各探测任务最新有效延迟均值；城市与星标取成员**最严重**状态；`探针在线率` = 有上报的历史桶占比。 |
| 历史与隐私 | 1 小时 / 24 小时 / 7 天；24 小时每格 6 分钟，上限由 hub `history_days` 决定。仅两个 localStorage key：`pelagia:site_name`、`pelagia:ops:v1`（掉线 / 恢复现场，最多 40 条）；其余不落盘、不上传。 |

24 小时预警：离线缺口累计 ≥1 分钟为注意、≥30 分钟为异常；CPU 桶均值 ≥80% 1 格提示 / 2–5 格注意 / ≥6 格异常，峰值 ≥90% 连续 3 格注意 / ≥95% 连续 3 格异常；内存 / 磁盘 ≥90% 1–2 格注意 / ≥3 格异常（排除当前未完成桶）。

## 快捷键

| 按键 | 作用 |
|---|---|
| <kbd>L</kbd> 或左栏 / 底栏「节点」、机群条「全部 N 台」 | 开关探针列表；详情里按 <kbd>Esc</kbd> 返回列表 |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> <kbd>5</kbd> | 节点 / 图层 / 生态 / 预警 / 关于 |
| <kbd>Esc</kbd> | 关闭面板 / 返回列表 / 回到星球原貌 |
| <kbd>空格</kbd> | 暂停或继续星球演化（不影响探针数据，不再停自动环绕） |
| <kbd>R</kbd> <kbd>A</kbd> <kbd>T</kbd> | 回到轨道 / 自动环绕 / 切换斜视 |
| <kbd>+</kbd> <kbd>−</kbd> <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | 缩放 / 旋转 |
| <kbd>P</kbd> <kbd>H</kbd> <kbd>F</kbd> <kbd>M</kbd> | 照片 / 沉浸 / 全屏 / 声音 |
| <kbd>?</kbd> | 打开帮助手册 |
| <kbd>Tab</kbd> | 在页面控件间移动焦点（1.1.0 起列表改按 <kbd>L</kbd>） |

## 安装与升级

**新装（上传主题包）**

1. 从 [Releases](https://github.com/akanotanin/monitor-theme-pelagia/releases/latest) 下载 `theme.tar.gz`（可同时下载 `theme.tar.gz.sha256`）。
2. 在 Monitor 后台「主题」页上传。
3. 校验（可选）：`sha256sum -c theme.tar.gz.sha256`。

也可以走「主题 → 从 GitHub 安装」（Monitor hub 1.3.2+）：填入 `https://github.com/akanotanin/monitor-theme-pelagia`。

**升级** — 主题卡片点「从 GitHub 更新」，或手动上传新的 `theme.tar.gz`。发布资产只有 `theme.tar.gz` 与 `theme.tar.gz.sha256`。

**主题设置** — 没有设置项；站点名跟随 hub，显示在品牌行与页签。

## 兼容与降级

- **Monitor hub**：需要 1.3.2+；完整字段建议 1.6+。旧字段缺失时自动回退（不显示到期、流量按 1024 进制、`/api/ws` 不可用时 5 秒轮询）。
- **浏览器**：需要 WebGL 2 与硬件加速；不支持时自动进入「列表模式」：状态台、机群条、机群板、列表、预警、详情与 2D 图表照常，只隐藏 3D 星球。
- **减弱动效**：`prefers-reduced-motion` 暂停演化、自动环绕、事件轮播与探针场动效，数据仍实时刷新。
- **已知限制**：不做 B-full 生态耦合、跨城链路、30+ 台折叠 / 虚拟化、历史异常时间线、访客探针层开关与主题设置项。30 台级别由横向机群条、避让式边缘指示与列表 / 预警承载，不折叠节点。

## 开发

- 目录：`src/`（`probe.js`、`probe.css`、`build.py`）、`assets/`（基座与地理数据）、`tools/`（校验、打包、预览图与生成脚本）、`release-notes/`。
- 构建与校验：

  ```bash
  python3 src/build.py
  python3 tools/verify.py
  python3 tools/pack.py
  python3 tools/verify_release_notes.py --all
  ```

- 打包可复现：连跑两次 `python3 tools/pack.py`，两次 `sha256sum release/theme.tar.gz` 应相同。
- 预览图：原始截图放 `preview-src/`（已 gitignore）；`python3 tools/make_previews.py --src preview-src` 导出，`--check` 审计尺寸与预算。
- 发布说明：`release-notes/<tag>.md` 随 tag 入仓，`release.yml` 用 `--notes-file` 发布；流程见 [release-notes/README.md](release-notes/README.md)。

## 许可

MIT。内嵌的 three.js、地形 / 地理数据与国旗图标来源见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
