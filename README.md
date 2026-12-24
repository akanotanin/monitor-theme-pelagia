<h1 align="center">pelagia</h1>

<p align="center"><strong>把一颗会自行演化的真实地球，做成一台 3D 探针。</strong></p>

<p align="center">极简探针（<a href="https://github.com/monitor-probe/monitor">Monitor</a>）第三方主题 · 纯静态单文件 · 只读 hub 公开接口 · 离线可用</p>

<p align="center">
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml"><img src="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml/badge.svg?branch=master" alt="CI"></a>
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/releases/latest"><img src="https://img.shields.io/github/v/release/akanotanin/monitor-theme-pelagia?label=release" alt="Release"></a>
  <img src="https://img.shields.io/badge/license-MIT-3b82f6" alt="MIT">
</p>

<p align="center">
  <img src="preview.png?v=4" width="880" alt="pelagia · 洄星 —— 真实地球上的探针主题">
</p>

每台服务器是一枚落在**真实城市**上的星标：首页地球在左、服务器列表在右，在线状态、机器读数和正在发生的事一眼可见；点开列表卡片，详情与曲线就在同一块右栏内就地展开，不遮挡地球。

> **星球是活的**：雪线、森林、云雨和海洋生物随季节自行演化；所有探针读数来自 hub 公开接口，生态只在你的浏览器里生长。

## 预览

<p align="center"><sub>实拍演示界面（匿名节点名），点击图片可查看大图</sub></p>

| 首屏 · 分栏地球 | 星轨载入 |
|:---:|:---:|
| <a href="preview-home.png"><img src="preview-home.png?v=3" width="420" alt="首屏 · 分栏地球"></a> | <a href="preview-boot.png"><img src="preview-boot.png?v=2" width="420" alt="星轨载入"></a> |

| 节点详情 · 资源 | 节点详情 · 网络延迟 |
|:---:|:---:|
| <a href="preview-detail.png"><img src="preview-detail.png?v=6" width="420" alt="节点详情 · 资源"></a> | <a href="preview-latency.png"><img src="preview-latency.png?v=5" width="420" alt="节点详情 · 网络延迟"></a> |

| 手机端 · 服务器列表 | 手机端 · 节点详情 |
|:---:|:---:|
| <a href="preview-mobile-list.png"><img src="preview-mobile-list.png?v=3" width="200" alt="手机端 · 服务器列表"></a> | <a href="preview-mobile-detail.png"><img src="preview-mobile-detail.png?v=5" width="200" alt="手机端 · 节点详情"></a> |

## 能做什么

| | 模块 | 内容 |
|:---:|---|---|
| 🌍 | **真实地球** | 40,962 格测地网格按 Natural Earth 海岸线与全球高程重塑；930 个中文地名按坐标逐格匹配——渤海、黄海、南海、台湾海峡、喜马拉雅山脉…… |
| 🌐 | **星轨载入** | 载入时亮起一颗自转的地球：真实海陆轮廓、云层与大气辉光，衬线 `PELAGIA` 标题下的香槟金轨道环、小卫星与金色城市星标随进度逐一点亮，细轨进度条由金渐入薄荷色。 |
| 🧭 | **服务器列表栏** | 首页左侧地球、右侧列表栏：在线／离线计数、筛选框与服务器列表（CPU／RAM／磁盘、本月流量、实时速率、今日流量、三网延迟）。点卡片在同一块右栏内展开详情（列表 ↔ 详情切换，不遮挡地球），选中星标自动高亮对应卡片；右上「沉浸观赏」（快捷键 H）可收起界面、整屏看地球。 |
| 🛰️ | **探针事件** | 首屏只为地球、品牌与右侧列表栏让位：左下轮播离线／恢复、到期、流量、丢包与高延迟，点事件可直达对应节点。左上角金色标识旁显示 hub 设置的站点标题（未设置时回退「洄星」）。 |
| 📍 | **城市星标** | 一座城市一枚星标；同城多台聚合为 `Tokyo · 3` 并在靠近时展开成按台排列的小星标。圆点按网络健康着色（绿／金／红，离线珊瑚红），悬停可看每台机器与延迟、丢包。 |
| 🗂️ | **服务器详情** | 在右侧列表栏点任意卡片，详情就在同一块右栏内就地展开（不遮挡地球）：九格读数 + 探测概览（可用率／延迟均值／延迟峰值／丢包）+「资源／网络延迟」页签：单列资源曲线与多线路延迟图，支持 1 小时／24 小时／7 天，悬停看逐点读数；左上返回箭头或 Esc 回到列表。 |
| 🔔 | **到期预警** | 到期日与剩余天数一眼可见（7 天内红、30 天内金）；并发分析近 24 小时历史找出离线缺口与持续高负载，支持重新分析；掉线／恢复现场只记在本地。 |
| 🌱 | **活星球** | 观测图层（温度、湿度、森林、积雪……）、生态干预（雨、旱、火、鹿群、狐狸、珊瑚……）、昼夜与云雨、时间与倍速继续在星球上运行（快捷键照常可用）。 |
| ⚡ | **实时** | `/api/ws` 推送，断线自动回退轮询；站点标题、图标跟随 hub，不连任何外部资源。不支持 WebGL 2 时直接打开探针列表悬浮层，列表、详情与曲线照常可用。 |

## 快捷键

| 按键 | 作用 |
|---|---|
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> <kbd>5</kbd> | 节点（选中星标时原位观测）／图层／生态／预警／关于 |
| <kbd>空格</kbd> | 暂停或继续星球演化 |
| <kbd>R</kbd> <kbd>A</kbd> <kbd>T</kbd> | 回到轨道／自动环绕开关（默认开）／切换斜视 |
| <kbd>+</kbd> <kbd>−</kbd> <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | 缩放／旋转 |
| <kbd>P</kbd> <kbd>H</kbd> <kbd>F</kbd> <kbd>M</kbd> | 无界面照片／沉浸观赏／全屏／声音 |
| <kbd>Esc</kbd> | 关闭服务器详情／面板；无面板时回到星球自然原貌 |

> 拖拽或滚轮缩放只是临时暂停自转：缩回轨道高度约 0.4 秒后恢复自转，拖动松手约 2 秒后恢复；按 <kbd>A</kbd> 才会彻底关闭或开启自转。

## 安装

1. 首次安装：从 [Releases](https://github.com/akanotanin/monitor-theme-pelagia/releases) 下载 `theme.tar.gz`，在探针后台「主题」页上传。
2. 之后：在主题卡片上点「从 GitHub 更新」。

> **主题设置**：没有设置项。本主题不声明任何配置，后台主题卡片上也没有「主题设置」入口；站点标题、站点图标沿用 hub 的「设置」。

源码在 `src/`，素材数据在 `assets/`；本地构建与复验：`python3 src/build.py && python3 tools/verify.py && python3 tools/pack.py`。

## 许可

MIT。内嵌的 three.js 与地形／地理数据来源见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
