<div align="center">

# 逐潮 · TidePulse

**城市流动商业「分时追流」与空间智能调度平台**  
*Dynamic Time-Slotted Spatial Scheduling & Weather-Contingency AI Engine for Mobile Commerce*

[![Next.js](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Motion](https://img.shields.io/badge/Motion-12-F59E0B?style=flat-square)](https://motion.dev/)
[![Amap](https://img.shields.io/badge/高德_MCP_2.0-千舆_MCP-38BDF8?style=flat-square)](https://lbs.amap.com/)
[![DeepSeek](https://img.shields.io/badge/LLM-DeepSeek-A78BFA?style=flat-square)](https://www.deepseek.com/)

2026 高德空间智能开发者大赛「探图者计划」 **V2 图师 · 形式 B（使用高德 AI 能力的应用）** 参赛作品

</div>

---

## 一、项目简介

移动咖啡车、后备箱市集、品牌快闪车与夜间轻食车正在成为城市商业的新毛细血管，但经营者每天都面临四个核心痛点：

1. **人流潮汐剧变**：早高峰办公区爆单，午后迅速转向滨江与文创街区，夜间则向夜市聚集；工作日与周末/节假日的客流结构截然不同。
2. **盲目扎堆与折返空驶**：缺少周边 500m 同业竞品密度与全局路网视野，跨城转场容易绕路、卡红绿灯、白耗油电与备货时间。
3. **极端天气零预案**：暴雨突发时户外点位断崖式掉单，却缺少可即刻切换的合法室内避雨 Plan B。
4. **新兴业态缺乏选点模型**：贝果车、精酿移动吧、宠物鲜食冰激凌车等新业态无法套用单一模板。

**逐潮 · TidePulse** 深度融合 **高德千舆 MCP**、**高德 MCP Server 2.0**、**驾车路径规划 v5 实时路况**、**JS API 2.0 3D 地图** 与 **DeepSeek 大模型**，将“看地图凭感觉出摊”升级为 **「全局三段联合寻优 → 证据链可解释精算 → 暴雨一键避雨切换 → 高德专属出摊地图直达」** 的闭环空间智能工作台。

---

## 二、核心能力矩阵

| 能力模块 | 说明 |
| --- | --- |
| **双城精调 + 全国覆盖** | 深度内置 **上海**（11 点位）与 **成都**（11 点位）真实 GCJ-02 坐标、24h 潮汐曲线与室内 Plan B 载体；支持输入**全国任意城市**实时拉取高德 POI 自动生成方案 |
| **工作日 / 节假日双潮汐** | 一键切换工作日通勤潮汐与周末/节假日休闲潮汐，自动重算写字楼/滨水公园/文创街区/夜市权重，并自动对齐千舆查询日期至最近的真实工作日或周末日 |
| **AI 自定义业态建模** | 除 4 类预置业态（移动咖啡车 / 后备箱市集 / 品牌快闪车 / 夜间轻食车）外，支持输入**任意餐饮/零售业态名称 + 描述**，由 DeepSeek 推导高德竞品关键词、客单价、毛利率、早午晚载体偏好与实战选点建议 |
| **全局三段联合寻优** | 枚举 `(早, 午, 晚)` 候选组合并引入防折返惩罚 `computeBacktrackPenalty`，实时输出路线顺路度与评级，拒绝贪心绕路 |
| **高德 v5 实时路况与策略** | 真实解析 **TMC 分段拥堵状态、红绿灯数与过路费**，支持 `躲避拥堵 / 速度最快 / 少红绿灯 / 距离最短` 四种策略与 `AMap.TileLayer.Traffic` 路况图层 |
| **千舆 MCP 实景洞察** | 按需手动触发 **500m 品类统计**、**T-3 去重到访人数与客群画像** 及 **15 分钟真实步行等时圈多边形**（带 60 分钟强缓存，严控积分消耗） |
| **暴雨一键室内 Plan B** | 实时接入高德天气；点击「暴雨PlanB」即可全自动切换合法室内中庭/连廊/交通枢纽载体并重算备货上限与净利 |
| **AI 调度官联动地图** | 支持自然语言直接操控 3D 地图（飞跃点位、切换城市/节假日/暴雨模拟、开启实时路况、调整路线策略、绘制 15 分钟等时圈） |
| **高德专属出摊地图** | 自动调用 `resolveAmapPoiId` 对齐真实高德 `poiId`，通过 MCP 2.0 生成带官方二维码的专属出摊地图（异常平滑降级至官方 URI 多点导航），支持一键导出 Markdown 执行单 |

---

## 三、高德平台与 AI 能力接入清单

| 平台能力 | 接入方式 | 业务用途 |
| --- | --- | --- |
| 高德 Web 服务 · 实时天气 | `/v3/weather/weatherInfo` | 获取城市实况天气与降水触发信号 |
| 高德 Web 服务 · 地理编码与 POI | `/v3/geocode/geo`, `/v3/place/text`, `/v3/place/around` | 全国任意城市扩展、真实 `poiId` 解析、500m 同业竞品密度扫描 |
| 高德 Web 服务 · 驾车路径 v5 | `/v5/direction/driving`（v3 自动兜底） | 解析 TMC 分段拥堵、红绿灯数、过路费与真实折线 |
| 高德 JS API 2.0 3D | 服务端安全反代 `/_AMapService/*` | `darkblue` 3D 建筑底图、`AMap.TileLayer.Traffic`、等时圈、潮汐光晕与黑曜石标牌 Marker |
| 高德 MCP Server 2.0 | `https://mcp.amap.com/mcp` (`Streamable HTTP`) | `maps_schema_personal_map` 生成专属出摊地图与二维码 |
| 高德千舆 MCP | `https://aicloud.amap.com/rest/api/qianyu/mcp` | `poi_category_stats`、`single_location_profile`、`isochrone`、`personal_map` 及异步任务轮询 |
| DeepSeek LLM | OpenAI 兼容 API (`deepseek-chat`) | 自定义业态参数建模、自然语言空间意图解析与结构化地图指令生成 |

---

## 四、系统架构

```mermaid
flowchart LR
    U["用户 / 流动商业主理人"] --> UI["Next.js 15 + React 19\nObsidian Cartography & Motion UI"]
    UI --> API_SCH["/api/schedule\n全局三段寻优与精算"]
    UI --> API_BIZ["/api/analyze-business\nAI 自定义业态建模"]
    UI --> API_COP["/api/copilot\nAI 调度官指令解析"]
    UI --> API_QY["/api/qianyu-insight\n千舆画像与等时圈"]
    UI --> API_PM["/api/personal-map\n专属地图生成"]
    UI --> PROXY["/_AMapService/*\n服务端安全反代"]

    API_SCH --> ENG["确定性空间算子\nscheduler.ts"]
    API_SCH --> AMAP_WEB["高德 Web API v3/v5\n天气 · 竞品 · 路况"]
    API_QY --> QIANYU["高德千舆 MCP\n(60min 缓存)"]
    API_PM --> MCP2["高德 MCP Server 2.0\npersonal_map"]
    API_BIZ --> LLM["DeepSeek LLM"]
    API_COP --> LLM
    PROXY --> AMAP_JS["高德 JS API 2.0\n3D 底图 & 矢量样式"]
```

---

## 五、确定性空间评分模型

为避免大模型“拍脑袋编造数据”，所有分值、备货量与净利均由 [scheduler.ts](src/lib/engine/scheduler.ts) 中的确定性算子实时计算：

- **潮汐分（0–45）**：依据时段小时潮汐均值 × **工作日/节假日场地系数** × 业态亲和权重加权计算；
- **载体匹配与合规分（0–30）**：结合业态对写字楼、滨水公园、文创街区、夜市、商场中庭与枢纽的亲和矩阵；
- **竞品折减（平滑对数饱和）**：

  $$P_{\text{comp}} = \min\Big(18,\ \log_2(N_{\text{500m}} + 1) \times 3.1 \times w_{\text{comp}}\Big)$$

  既真实反映高密度商圈的竞争压力，也避免上海核心区 20+ 家咖啡竞品直接击穿得分下限；
- **全局三段联合寻优与防折返惩罚**：枚举 Top-6 早/午/晚候选组合，对总转场距离与折返绕路施加 `computeBacktrackPenalty`，同步输出路线顺路度（`zigzagRatio`）与评级；
- **ROI 备货精算**：按单日最大备货上限、毛利率、客单价、固定成本及真实转场油电损耗动态分配三段备货量并输出预估净利。

---

## 六、前端视觉与微交互设计

界面采用 **Obsidian Cartography（黑曜石测绘台）** 设计体系，并融合 **Motion Primitives / React Bits / Aceternity UI / Modern Web Guidance** 设计语言：

- **`SlidingNumber`**：里程表式弹簧滚轮数字，切换城市/节假日/拖动 ROI 或 24h 时钟时平滑翻滚；
- **`SpotlightCard`**：基于 `useMotionValue` 的 60fps 鼠标跟随柔光聚光灯点位卡，零 React 重渲染开销；
- **`BorderTrail`**：CSS `offset-path` 驱动的边缘巡航柔光光束，用于聚焦点位卡与主行动按钮；
- **`SpringPill`**：基于 `layoutId` 共享元素的弹簧滑块，覆盖城市、业态、日类型、时段与右侧 Tab 全部分段器；
- **`TextShimmer` & `MagneticButton`**：流光文字质感与克制磁吸微动，配合 `@media (prefers-reduced-motion)` 完整无障碍保护；
- **Modern Web Standards**：原生 `<dialog>` 与 `popover="auto"` + CSS Anchor Positioning 锚定浮层、标准 `scrollbar-color` 与 `100dvh` 响应式视口。

---

## 七、快速启动

### 1. 克隆并安装依赖

```bash
git clone https://github.com/NearCai/TidePulse.git
cd TidePulse
npm install
```

### 2. 配置环境变量

复制 `.env.example` 为 `.env.local`，填入你自己的密钥（`.env.local` 已被 `.gitignore` 严格排除，切勿提交到仓库）：

```bash
cp .env.example .env.local
```

| 变量名 | 必填 | 说明 |
| --- | :---: | --- |
| `AMAP_WEB_SERVICE_KEY` | 推荐 | 高德 Web 服务 Key（天气、POI 竞品、驾车 v5、MCP 2.0、千舆 MCP） |
| `NEXT_PUBLIC_AMAP_JS_KEY` | 推荐 | 高德 JS API 2.0 Key（未配置时自动降级为黑曜石战术投影底图） |
| `AMAP_JS_SECURITY_CODE` | 推荐 | 高德 JS API 安全密钥（仅服务端反代 `/_AMapService/*` 注入，绝不下发前端） |
| `QIANYU_MCP_URL` | 可选 | 默认 `https://aicloud.amap.com/rest/api/qianyu/mcp` |
| `LLM_API_KEY` | 推荐 | DeepSeek（或任意 OpenAI 兼容）API Key |
| `LLM_BASE_URL` | 可选 | 默认 `https://api.deepseek.com` |
| `LLM_MODEL` | 可选 | 默认 `deepseek-chat` |

### 3. 启动、测试与构建

```bash
# 本地开发
npm run dev

# 运行确定性调度引擎单元测试（9/9）
npm test

# 生产构建与启动
npm run build
npm run start
```

打开 `http://localhost:3000` 即可体验。

---

## 八、目录结构

```text
TidePulse/
├── docs/superpowers/specs/       # 产品与架构设计文档
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── amap-proxy/       # 高德 JS API 2.0 安全反代（分流 styles/vectormap/restapi）
│   │   │   ├── analyze-business/ # DeepSeek 自定义业态建模接口
│   │   │   ├── copilot/          # AI 空间调度官结构化指令接口
│   │   │   ├── health/           # 环境变量布尔状态自检（不暴露明文）
│   │   │   ├── personal-map/     # 高德 MCP 2.0 / 千舆专属出摊地图
│   │   │   ├── qianyu-insight/   # 千舆客群画像与 15 分钟等时圈
│   │   │   └── schedule/         # 全局三段联合寻优与实时精算
│   │   ├── globals.css           # Obsidian Cartography Token & 动效样式
│   │   ├── layout.tsx
│   │   └── page.tsx              # 主应用工作台与 MotionConfig
│   ├── components/
│   │   ├── motion/Primitives.tsx # SlidingNumber / SpotlightCard / BorderTrail / SpringPill 等
│   │   ├── TopBar.tsx            # 极简指挥顶栏与流光加载条
│   │   ├── AmapSandbox.tsx       # 3D 地图沙盘 / 战术降级底图 / 悬浮 HUD 与 24h 指挥坞
│   │   ├── RightDrawer.tsx       # 三段追流时间轴 / 垂直路网连接轨 / AI 调度官 / 证据监控
│   │   ├── CustomBusinessModal.tsx
│   │   └── PersonalMapModal.tsx
│   ├── data/presets.ts           # 双城候选点、24h 潮汐数组、室内 Plan B 与预置业态
│   ├── lib/
│   │   ├── amap/                 # webApi / mcpClient / qianyuClient / cache
│   │   └── engine/               # scheduler.ts 及 Vitest 单元测试
│   └── types/popup.ts
├── next.config.ts
└── package.json
```

---

## 九、Git 提交规范

项目遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范：

- `feat(scope):` 新增功能或交互体验升级
- `fix(scope):` 修复 bug 或兼容性问题
- `docs(scope):` 文档与 README 更新
- `refactor(scope):` 代码结构重构（不改变行为）
- `test(scope):` 新增或修正单元测试
- `chore(scope):` 构建配置与依赖维护

---

## 十、致谢

- 感谢 [高德开放平台](https://lbs.amap.com/) 与 **高德千舆 MCP** 提供的空间智能与实时路网能力
- 动效与 UI 设计参考：[Motion Primitives](https://motion-primitives.com)、[React Bits](https://reactbits.dev)、[Aceternity UI](https://ui.aceternity.com)、[Cult UI](https://cult-ui.com)、[Animate UI](https://animate-ui.com) 及 **Modern Web Guidance** 标准实践
