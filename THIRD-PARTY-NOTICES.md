# 第三方声明

主题包内嵌了下列第三方作品，按各自许可使用。

## three.js

本主题的星球渲染基于 three.js（https://threejs.org），MIT 许可：

```
The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## 地球地形与地理数据

- 海陆轮廓：Natural Earth 1:110m 陆地矢量数据（公有领域）。
- 陆地相对高程：公开的地球 bump 灰度栅格（源自 NASA 公开地球影像，仅用于相对起伏排序）。
- 城市坐标词典：公开的常见 IDC 城市经纬度整理（中英双语线索 + 国家码兜底）。
- 国旗小图标：取自同作者主题 monitor-theme-niwatori（MIT）的本地国旗集，内嵌为 data URI。
- 真实地名：自然地理区域/海域/国家名取自 Natural Earth（public domain）的 10m geography marine/regions 与 50m admin-0 数据集（含中文名，经繁→简与少量人工润色），按 40,962 格的坐标逐格匹配后内嵌为 Uint16 名称索引表。
