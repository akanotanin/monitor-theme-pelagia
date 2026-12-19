<h1 align="center">pelagia</h1>

<p align="center"><strong>把一颗会自行演化的真实地球，做成一台 3D 探针。</strong></p>

<p align="center">极简探针（<a href="https://github.com/monitor-probe/monitor">Monitor</a>）第三方主题 · 纯静态单文件 · 只读 hub 公开接口 · 离线可用</p>

<p align="center">
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml"><img src="https://github.com/akanotanin/monitor-theme-pelagia/actions/workflows/ci.yml/badge.svg?branch=master" alt="CI"></a>
  <a href="https://github.com/akanotanin/monitor-theme-pelagia/releases/latest"><img src="https://img.shields.io/github/v/release/akanotanin/monitor-theme-pelagia?label=release" alt="Release"></a>
  <img src="https://img.shields.io/badge/license-MIT-3b82f6" alt="MIT">
</p>

<p align="center">
  <img src="preview.png?v=2" width="880" alt="pelagia · 洄星 —— 真实地球上的探针主题">
</p>

每台服务器是一枚落在**真实城市**上的星标：首屏就能读到在线数、平均延迟和正在发生的事；点开星标或按 `Tab`，熟悉的数据面板就在星球上摊开。

> **星球是活的**：雪线、森林、云雨和海洋生物随季节自行演化；所有探针读数来自 hub 公开接口，生态只在你的浏览器里生长。

## 预览

<p align="center"><sub>实拍演示界面（匿名节点名），点击图片可查看大图</sub></p>

| 首屏 · 真实地球 | 探针列表（`Tab`） |
|:---:|:---:|
| <a href="preview-home.png"><img src="preview-home.png?v=1" width="420" alt="首屏 · 真实地球"></a> | <a href="preview-list.png"><img src="preview-list.png?v=2" width="420" alt="探针列表（Tab）"></a> |

| 节点详情 · 资源 | 节点详情 · 网络延迟 |
|:---:|:---:|
| <a href="preview-detail.png"><img src="preview-detail.png?v=3" width="420" alt="节点详情 · 资源"></a> | <a href="preview-latency.png"><img src="preview-latency.png?v=2" width="420" alt="节点详情 · 网络延迟"></a> |

| 手机端 · 探针列表 | 手机端 · 节点详情 |
|:---:|:---:|
| <a href="preview-mobile-list.png"><img src="preview-mobile-list.png?v=1" width="200" alt="手机端 · 探针列表"></a> | <a href="preview-mobile-detail.png"><img src="preview-mobile-detail.png?v=2" width="200" alt="手机端 · 节点详情"></a> |

## 能做什么

| | 模块 | 内容 |
|:---:|---|---|
| 🌍 | **真实地球** | 40,962 格测地网格按 Natural Earth 海岸线与全球高程重塑；858 个中文地名按坐标逐格匹配——渤海、黄海、南海、台湾海峡、喜马拉雅山脉…… |
| 🛰️ | **首屏状态** | 左上角金色标识旁显示 hub 设置的站点标题（未设置时回退「洄星」）；下方状态胶囊（在线数 · 平均延迟 · 实时推送／轮询）；左下「探针事件」轮播离线/恢复、到期、流量、丢包与高延迟；「预警」有异常时亮数字角标。 |
| 📍 | **城市星标** | 一座城市一枚星标；同城多台聚合为 `Tokyo · 3` 并在靠近时展开成按台排列的小星标。圆点按网络健康着色（绿／金／红，离线珊瑚红），悬停可看每台机器与延迟、丢包。 |
| 🗂️ | **探针列表** | `Tab` 或左栏「节点」打开。卡片含国旗、系统／虚拟化／核数、CPU／内存／磁盘／流量进度条（流量为 本月已用／套餐上限）、网速与今日流量、三网延迟与丢包、公开备注；实时刷新不闪烁。 |
| 📊 | **节点详情** | 九格读数 + 探测概览（可用率／延迟均值／延迟峰值／丢包）+「资源／网络延迟」页签：六张资源曲线与多线路延迟图，支持 1 小时／24 小时／7 天，悬停看逐点读数。 |
| 🔔 | **到期预警** | 到期日与剩余天数一眼可见（7 天内红、30 天内金）；并发分析近 24 小时历史找出离线缺口与持续高负载，支持重新分析；掉线／恢复现场只记在本地。 |
| 🌱 | **活星球** | 观测图层（温度、湿度、森林、积雪……）、生态干预（雨、旱、火、鹿群、狐狸、珊瑚……）、昼夜与云雨、时间与倍速都保留。 |
| ⚡ | **实时** | `/api/ws` 推送，断线自动回退轮询；站点标题、图标跟随 hub，不连任何外部资源。不支持 WebGL 2 时直接打开探针列表悬浮层，列表、详情与曲线照常可用。 |

## 快捷键

| 按键 | 作用 |
|---|---|
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> <kbd>5</kbd> | 节点（未选中→探针列表；已选中→原位观测）／图层／生态／预警／关于 |
| <kbd>Tab</kbd> | 开关探针列表悬浮层；详情里按 <kbd>Esc</kbd> 返回列表 |
| <kbd>空格</kbd> | 暂停或继续星球演化 |
| <kbd>R</kbd> <kbd>A</kbd> <kbd>T</kbd> | 回到轨道／自动环绕／切换斜视 |
| <kbd>+</kbd> <kbd>−</kbd> <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | 缩放／旋转 |
| <kbd>P</kbd> <kbd>H</kbd> <kbd>F</kbd> <kbd>M</kbd> | 无界面照片／沉浸观赏／全屏／声音 |
| <kbd>Esc</kbd> | 关闭面板／返回列表；无面板时回到星球自然原貌 |

## 安装

1. 首次安装：从 [Releases](https://github.com/akanotanin/monitor-theme-pelagia/releases) 下载 `theme.tar.gz`，在探针后台「主题」页上传。
2. 之后：在主题卡片上点「从 GitHub 更新」。

> **主题设置**：没有设置项。本主题不声明任何配置，后台主题卡片上也没有「主题设置」入口；站点标题、站点图标沿用 hub 的「设置」。

源码在 `src/`，素材数据在 `assets/`；本地构建与复验：`python3 src/build.py && python3 tools/verify.py && python3 tools/pack.py`。

## 许可

MIT。内嵌的 three.js 与地形／地理数据来源见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
