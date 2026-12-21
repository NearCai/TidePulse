# 逐潮 · TidePulse — 产品与技术设计文档（v2）

> 2026 高德空间智能开发者大赛「探图者计划」V2 图师 · 形式 B（使用高德 AI 能力的应用）

## 1. 定位与品牌

**逐潮（TidePulse）** 是面向**移动咖啡车、后备箱/创意市集、品牌快闪车、夜间轻食主理人**的「城市流动商业分时追流与空间智能调度官」。

- **核心升级（v2）**：
  1. **品牌升级**：「游击铺」→ **「逐潮 · TidePulse」**，突出「顺势追逐城市昼夜客流潮汐」的商业美学。
  2. **全局三段联合寻优 + 防折返**：由单段贪心升级为 `(早, 午, 晚)` 全局组合优化，引入 `computeBacktrackPenalty` 避免跨城折返绕路，并输出 `routeQuality`（极佳 / 合理 / 略绕行）。
  3. **高德驾车 v5 + 实时路况 + 策略切换**：接入 `/v5/direction/driving`（含真实 `tmcs` 分段拥堵、`traffic_lights` 红绿灯、`tolls` 过路费），支持 4 种路线策略（躲避拥堵 / 速度最快 / 少红绿灯 / 距离最短），3D 地图支持一键叠加 `AMap.TileLayer.Traffic` 实时路况图层。
  4. **高德千舆 MCP 真实 Schema 对接**：按需触发 `poi_category_stats`（同步 500m 围栏品类统计）、`single_location_profile`（异步 T-3 客群画像与到访人数）、`isochrone`（异步 15 分钟真实步行等时圈多边形绘制）、`personal_map`（含真实 `poiId` 解析的官方二维码与专属地图），并配合 60min 强缓存保护积分。
  5. **Modern Web Guidance 全面落地**：使用 `oklch()` / `color-mix(in oklab, ...)`、原生 `<dialog>` + `[popover]`、`@starting-style` + `transition-behavior: allow-discrete` + `overlay` 顶层动画、`container-type: inline-size`、`accent-color` 渐进增强、`linear()` 弹簧与 `:focus-visible` 高对比焦点环、`scrollbar-gutter: stable` 与 `overscroll-behavior: contain`。
