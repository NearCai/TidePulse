# 游击铺（PopUpPulse）产品与技术设计文档

> 2026 高德空间智能开发者大赛「探图者计划」V2 图师 · 形式 B（使用高德 AI 能力的应用）

## 1. 定位与目标

**游击铺（PopUpPulse）** 是面向**移动咖啡车、后备箱/创意市集、品牌快闪车、夜间轻食摊主**的「分时追流 + 天气应急 + ROI 备货 + 高德唤端」动态空间调度引擎。

- **解决什么痛点**：现有高德问店、高德经营通等产品聚焦固定铺面选址，而流动商业一天内需跨 2–3 个场景动态迁徙，且极易受天气突变、同业扎堆、转场空驶成本影响。
- **核心目标**：
  1. 深度打磨 **上海**（精品轻零售/品牌快闪标杆）与 **成都**（公园城市/外摆市集/夜经济标杆）双示范城，各精选 11–12 个真实合法 GCJ-02 商业锚点（含室内避雨 Plan B）。
  2. 支持 **全国任意城市** 实时 POI 搜索构建候选池，自动规划早/午/晚不重复三段式追流路线。
  3. 引入 **确定性空间调度与 ROI 精算引擎**（零随机、透明公式、三层可追溯证据链），拒绝让大模型编造数字。
  4. 提供 **暴雨 Plan B 一键切换**（自动替换露天点位为室内连廊/商场中庭并重算驾车转场路线）。
  5. 通过 **高德 MCP Server 2.0** 一键生成专属出摊地图并支持扫码唤起高德导航，以及通过 **高德千舆 MCP** 获取点位深度潮汐/客群洞察。
- **非目标**：
  - 不提供“城管巡查规避”等灰色/无数据源功能，所有点位严格锚定合法商业载体（写字楼广场、文创园、公园露营区、夜市街区、商场室内中庭）。
  - 不引入重型外部数据库，采用服务端内存 TTL 缓存降低配额与千舆积分消耗。

## 2. 总体架构

- **框架**：Next.js 15 App Router + TypeScript + Tailwind CSS v4（单仓全栈，便于一键部署公网 HTTPS 链接）。
- **密钥安全隔离**：
  - `AMAP_WEB_SERVICE_KEY`：仅服务端使用（高德 REST Web 服务、高德 MCP 2.0、千舆 MCP）。
  - `NEXT_PUBLIC_AMAP_JS_KEY`：浏览器端加载高德 JS API 2.0（仅绑定域名使用）。
  - `AMAP_JS_SECURITY_CODE`：仅服务端通过 `/_AMapService/* -> /api/amap-proxy/*` 反代注入，绝不下发浏览器。
  - `LLM_API_KEY`（DeepSeek）：仅服务端调用。
- **优雅降级**：未填写 Key 时使用内置真实 GCJ-02 双城坐标与确定性算子运行，并在顶部展示轻量配置提示；填写 Key 后自动切换全量实时模式，所有调用状态通过 Telemetry 实时透明展示。

## 3. 确定性空间调度与 ROI 算子

对候选点 `s`、时段 `slot ∈ {morning, afternoon, evening}` 与业态配置 `p`：

- `tidalScore`（0–45）：时段平均潮汐指数 × 0.45
- `audienceFitScore`（0–25）：`venueAffinity[slot][s.venueType]` × 25
- `competitionPenalty`（0–20）：同业 500m 竞品数 × 业态竞争惩罚系数（上限 20）
- `transferPenalty`（0–15）：距上一段真实/估算驾车耗时折减（上限 15）
- `weatherAdjustment`（-28 ~ +12）：雨天时露天点大幅扣分（按业态天气敏感系数加权），`indoorCapable === true` 室内点加分
- `totalScore = clamp(0, 100, tidalScore + audienceFitScore - competitionPenalty - transferPenalty + weatherAdjustment)`

财务精算：
- 根据曝光客流、时段转化率、客单价、毛利率、`maxDailyStock` 备货上限约束、固定成本与转场油电成本（每公里成本）计算各段预估单量、建议备货、营收、净利与全天 KPI，同时输出 **数据层 → 计算层 → 业务层** 三层证据链。

## 4. 高德能力清单

| 能力 | 接口 / 组件 | 用途 |
| :--- | :--- | :--- |
| 高德千舆 MCP | `https://aicloud.amap.com/rest/api/qianyu/mcp` | 单点深度客流潮汐与客群画像洞察（带强缓存控积分） |
| 高德 MCP Server 2.0 | `https://mcp.amap.com/mcp` (`maps_schema_personal_map`) | 一键生成今日出摊高德专属地图，支持手机扫码唤端导航 |
| 高德 Web 服务 API | 天气 `/v3/weather/weatherInfo`、POI `/v3/place/text` & `/v3/place/around`、驾车 `/v3/direction/driving`、地理编码 `/v3/geocode/geo` | 实时天气与雨天检测、全国任意城市锚点发现、500m 竞品统计、真实驾车转场路径与折线解码 |
| 高德 JS API 2.0 + 安全反代 | `AMap.Map` (3D darkblue)、`AMap.Buildings`、`AMap.Circle`、`AMap.Polyline`、`AMap.Marker` | 3D 建筑白模、动态潮汐热力圈、早午晚转场动线与点击联动 |

## 5. 界面与交互

深色都市指挥台风格（`#090E1A` 底色，早橙 `#F59E0B` / 午青 `#06B6D4` / 晚紫 `#A855F7` / 利润绿 `#10B981` / 竞品与暴雨红 `#F43F5E`）：
- **TopBar**：品牌标识、上海/成都一键切换 + 全国城市搜索、4 种业态切换、实时天气胶囊与「模拟暴雨 Plan B」按钮、密钥状态弹窗入口。
- **左侧 3D 地图沙盘**：高德 3D 地图（无 JS Key 时自动降级为可交互 GCJ-02 投影战术底图）、2D/3D 切换、竞品红点图层开关、悬浮 KPI 胶囊、24h 潮汐时间轴（含 Recharts 曲线与播放动画）、底部双主按钮（一键生成高德专属出摊地图 / 导出今日出摊执行单 Markdown）。
- **右侧指挥抽屉（3 Tab）**：
  1. `三段追流`：早/午/晚卡片、备选点一键替换与锁定、单点触发千舆洞察、可折叠 ROI & 备货模拟器滑块。
  2. `AI 调度官`：DeepSeek 对话框 + 快捷指令胶囊，返回结构化 `mapCommands` 实时驱动地图飞跃、换点、切天气、切城市、切图层。
  3. `证据链 & 监控`：数据层/计算层/业务层三层证据链 + 高德/MCP/千舆实时调用监控表。
