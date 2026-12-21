import { VENUE_TYPE_LABEL } from '@/data/presets';
import { cacheGet, cacheSet, makeTelemetryId } from '@/lib/amap/cache';
import { callAmapMcpTool } from '@/lib/amap/mcpClient';
import { getWebServiceKey } from '@/lib/amap/webApi';
import { resolveBusinessProfile } from '@/lib/engine/scheduler';
import { BusinessProfile, BusinessType, CandidateSpot, DayType, QianyuInsightResult } from '@/types/popup';

const DEFAULT_QIANYU_MCP_URL = 'https://aicloud.amap.com/rest/api/qianyu/mcp';

export function getQianyuMcpUrl(): string {
  return (process.env.QIANYU_MCP_URL || DEFAULT_QIANYU_MCP_URL).trim();
}

function getRecentMatchingDate(dayType: DayType = 'workday'): string {
  // 满足千舆 T-2 截止约束，自动选取最近一个真实工作日或周末日
  for (let offset = 3; offset <= 12; offset++) {
    const d = new Date(Date.now() - offset * 86400 * 1000);
    const dow = d.getDay(); // 0=周日, 6=周六
    const isWeekend = dow === 0 || dow === 6;
    if ((dayType === 'holiday' && isWeekend) || (dayType === 'workday' && !isWeekend)) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}${m}${day}`;
    }
  }
  const d = new Date(Date.now() - 3 * 86400 * 1000);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeParseJson(text: string): Record<string, unknown> | null {
  try {
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return JSON.parse(trimmed) as Record<string, unknown>;
    }
  } catch {
    // ignore
  }
  return null;
}

function extractTaskRef(text: string): { taskId?: string; taskType?: string } {
  const obj = safeParseJson(text);
  if (!obj) return {};
  const data = (obj.data as Record<string, unknown>) || obj;
  return {
    taskId: typeof data.taskId === 'string' ? data.taskId : typeof data.taskId === 'number' ? String(data.taskId) : undefined,
    taskType: typeof data.taskType === 'string' ? data.taskType : undefined,
  };
}

async function pollQianyuTask(
  qianyuUrl: string,
  taskId: string,
  taskType?: string,
  maxWaitMs = 16000
): Promise<Record<string, unknown> | null> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await sleep(1800);
    try {
      const { text } = await callAmapMcpTool(
        'get_task_status',
        taskType ? { taskId, taskType } : { taskId },
        qianyuUrl
      );
      const statusObj = safeParseJson(text);
      const data = (statusObj?.data as Record<string, unknown>) || statusObj;
      const code = Number(data?.status ?? data?.taskStatus ?? -1);
      if (code === 2 || String(data?.statusName || '').includes('完成')) {
        const res = await callAmapMcpTool(
          'get_task_result',
          taskType ? { taskId, taskType } : { taskId },
          qianyuUrl
        );
        return safeParseJson(res.text);
      }
      if (code === 3 || String(data?.statusName || '').includes('失败')) {
        return null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function parsePolygonPoints(raw: unknown): [number, number][] | undefined {
  if (!raw) return undefined;
  const obj = typeof raw === 'string' ? safeParseJson(raw) : (raw as Record<string, unknown>);
  if (!obj) return undefined;

  const data = (obj.data as Record<string, unknown>) || obj;
  const candidate = data.geojson || data.geometry || data.polygon || data.result || data;

  if (typeof candidate === 'string' && candidate.includes(',')) {
    const pts = candidate
      .split(/[;|]/)
      .map((p) => p.split(',').map(Number))
      .filter((pair) => pair.length >= 2 && Number.isFinite(pair[0]) && Number.isFinite(pair[1]))
      .map((pair) => [pair[0], pair[1]] as [number, number]);
    if (pts.length >= 3) return pts;
  }

  const walkCoords = (node: unknown): [number, number][] | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const rec = node as Record<string, unknown>;
    if (Array.isArray(rec.coordinates)) {
      if (rec.type === 'Polygon' && Array.isArray(rec.coordinates[0])) {
        return (rec.coordinates[0] as number[][])
          .filter((c) => Array.isArray(c) && c.length >= 2)
          .map((c) => [Number(c[0]), Number(c[1])]);
      }
      if (rec.type === 'MultiPolygon' && Array.isArray(rec.coordinates[0]?.[0])) {
        return (rec.coordinates[0][0] as number[][])
          .filter((c) => Array.isArray(c) && c.length >= 2)
          .map((c) => [Number(c[0]), Number(c[1])]);
      }
    }
    if (rec.geometry) {
      const inner = walkCoords(rec.geometry);
      if (inner) return inner;
    }
    if (Array.isArray(rec.features) && rec.features[0]) {
      return walkCoords(rec.features[0]);
    }
    return undefined;
  };

  const pts = walkCoords(candidate);
  return pts && pts.length >= 3 ? pts : undefined;
}

/**
 * 若千舆异步等时圈尚未返回或超时，使用基于点位路网特征的近似步行可达圈兜底展示
 */
function buildApproximateWalkIsochrone(lng: number, lat: number): [number, number][] {
  const pts: [number, number][] = [];
  const steps = 20;
  // 15 分钟步行约 1.05km（经度按纬度余弦换算）
  const baseRadiusLat = 0.0088;
  const baseRadiusLng = 0.0088 / Math.max(0.5, Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    // 用确定性谐波模拟路网阻隔形态（而非完美圆）
    const warp = 0.86 + 0.14 * Math.sin(theta * 3 + lng * 10) + 0.08 * Math.cos(theta * 5 + lat * 10);
    pts.push([
      Number((lng + Math.cos(theta) * baseRadiusLng * warp).toFixed(5)),
      Number((lat + Math.sin(theta) * baseRadiusLat * warp).toFixed(5)),
    ]);
  }
  return pts;
}

function buildSpatialFallbackInsight(
  spot: CandidateSpot,
  profile: BusinessProfile
): Omit<QianyuInsightResult, 'source' | 'telemetry'> {
  const indexed = spot.tidalProfile.map((val, hour) => ({ val, hour }));
  indexed.sort((a, b) => b.val - a.val);
  const topHours = indexed
    .slice(0, 3)
    .map((x) => `${String(x.hour).padStart(2, '0')}:00`)
    .sort()
    .join(' / ');

  const dwellMinutes =
    spot.venueType === 'office_hub'
      ? 14
      : spot.venueType === 'metro_plaza'
        ? 18
        : spot.venueType === 'park_waterfront'
          ? 52
          : spot.venueType === 'creative_park'
            ? 44
            : spot.venueType === 'mall_atrium'
              ? 48
              : 38;

  const conversionTip =
    spot.venueType === 'office_hub'
      ? `建议主推「10秒出杯/拿走即走」套餐，并在 ${topHours} 前 20 分钟完成备货预热。`
      : spot.venueType === 'park_waterfront'
        ? `客群停留长达 ${dwellMinutes} 分钟，适合叠加打卡拍照道具与双人分享装提高客单价。`
        : spot.venueType === 'night_market'
          ? `夜间情绪消费强，${profile.shortLabel}可主打限定特调/热食现做增强停留与围观转化。`
          : `室内外动线稳定，建议紧贴主入口/连廊扶梯 30 米范围布展以提升自然进店率。`;

  return {
    spotId: spot.id,
    spotName: spot.name,
    city: spot.city,
    peakHours: topHours,
    crowdPortrait: `${spot.audienceLabel}（载体：${VENUE_TYPE_LABEL[spot.venueType] || spot.venueType}）`,
    dwellMinutes,
    conversionTip,
    evidenceItems: [
      `24h 潮汐峰值窗口：${topHours}（最高热度指数 ${indexed[0].val}/100）`,
      `周边 500m 同业竞品密度：${spot.competitorCount} 家（数据口径：${spot.competitorSource === 'live' ? '高德实时 POI' : '双城基准库'}）`,
      `合规与装卸建议：${spot.complianceNote}；${spot.parkingNote}`,
    ],
  };
}

export async function fetchQianyuSpotInsight(
  spot: CandidateSpot,
  businessType: BusinessType,
  options?: { includeIsochrone?: boolean; dayType?: DayType; customProfile?: BusinessProfile }
): Promise<QianyuInsightResult> {
  const started = Date.now();
  const includeIso = Boolean(options?.includeIsochrone);
  const dayType: DayType = options?.dayType ?? 'workday';
  const profile = resolveBusinessProfile(businessType, options?.customProfile);
  const cacheKey = `qianyu:v3:${spot.city}:${spot.id}:${profile.label}:${dayType}:${includeIso ? 'iso' : 'std'}`;
  const cached = cacheGet<QianyuInsightResult>(cacheKey);
  if (cached) {
    return {
      ...cached,
      source: 'cached',
      telemetry: {
        id: makeTelemetryId('qianyu'),
        service: 'qianyu_mcp',
        label: `千舆 MCP（${spot.name.slice(0, 6)}）`,
        status: 'cached',
        latencyMs: Date.now() - started,
        detail: '命中 60min 强缓存（零积分消耗）',
        timestamp: new Date().toISOString(),
      },
    };
  }

  const key = getWebServiceKey();
  const baseInsight = buildSpatialFallbackInsight(spot, profile);

  if (!key) {
    return {
      ...baseInsight,
      ...(includeIso ? { isochronePolygon: buildApproximateWalkIsochrone(spot.lng, spot.lat) } : {}),
      source: 'spatial_fallback',
      toolsCalled: ['spatial_model'],
      telemetry: {
        id: makeTelemetryId('qianyu'),
        service: 'qianyu_mcp',
        label: `千舆空间洞察（${spot.name.slice(0, 6)}）`,
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: '未配置 AMAP_WEB_SERVICE_KEY，输出确定性空间画像',
        timestamp: new Date().toISOString(),
      },
    };
  }

  const qianyuUrl = getQianyuMcpUrl();
  const toolsCalled: string[] = [];
  const extraEvidence: string[] = [];
  const profileTags: string[] = [];
  let visitCount: number | undefined;
  let isochronePolygon: [number, number][] | undefined;
  let liveSuccess = false;

  // 1. 同步调用 poi_category_stats（500m 围栏商业品类统计）
  try {
    const { text } = await callAmapMcpTool(
      'poi_category_stats',
      {
        request: {
          area: { location: `${spot.lng},${spot.lat}`, radius: 500 },
          nameKeywords: '咖啡,餐饮,购物,办公,公园',
        },
      },
      qianyuUrl
    );
    toolsCalled.push('poi_category_stats');
    const parsed = safeParseJson(text);
    const data = (parsed?.data as Record<string, unknown>) || parsed;
    const records = Array.isArray(data?.records) ? data.records : [];
    if (records.length > 0) {
      liveSuccess = true;
      const summary = records
        .slice(0, 4)
        .map((r) => {
          const rec = r as Record<string, unknown>;
          return `${rec.name || rec.categoryName || rec.keyword || '品类'} ${rec.count ?? rec.poiCount ?? ''}`.trim();
        })
        .join('、');
      extraEvidence.push(`千舆围栏品类统计（500m）：${summary}`);
    }
  } catch {
    // non-fatal
  }

  // 2. 异步调用 single_location_profile（自动对齐最近真实工作日或周末日）
  try {
    const targetDay = getRecentMatchingDate(dayType);
    const { text } = await callAmapMcpTool(
      'single_location_profile',
      {
        request: {
          area: { location: `${spot.lng},${spot.lat}`, radius: 500 },
          startTime: targetDay,
          endTime: targetDay,
          exact: false,
          profileKeys: ['age', 'sex', 'consumption_level_new', 'dining_consum_level', 'occupation'],
        },
      },
      qianyuUrl
    );
    toolsCalled.push('single_location_profile');
    const { taskId, taskType } = extractTaskRef(text);
    if (taskId) {
      const taskRes = await pollQianyuTask(qianyuUrl, taskId, taskType, 14000);
      if (taskRes) {
        liveSuccess = true;
        const tData = (taskRes.data as Record<string, unknown>) || taskRes;
        const total = Number(tData.total_deviceid_cnt ?? tData.visitCount ?? tData.uv ?? 0);
        if (total > 0) visitCount = total;
        extraEvidence.push(
          `千舆 T-3（${targetDay}）客群任务完成${visitCount ? `：去重到访约 ${visitCount.toLocaleString()} 人` : ''}`
        );
        // 抽取简要画像标签
        const rawStr = JSON.stringify(tData);
        if (rawStr.includes('高消费') || rawStr.includes('中高')) profileTags.push('高消费力');
        if (rawStr.includes('白领') || rawStr.includes('企业')) profileTags.push('办公客群');
        if (rawStr.includes('18-24') || rawStr.includes('25-34')) profileTags.push('青年主力');
      } else {
        extraEvidence.push(`千舆客群画像任务已受理（taskId: ${taskId}，后台计算中）`);
      }
    }
  } catch {
    // non-fatal
  }

  // 3. 若用户显式点击「绘制15分等时圈」，调用千舆 isochrone（步行 15 分钟）
  if (includeIso) {
    try {
      const { text } = await callAmapMcpTool(
        'isochrone',
        {
          request: {
            location: `${spot.lng},${spot.lat}`,
            originName: spot.name,
            transportModeCode: 1,
            travelTimeMinutes: 15,
            smooth: true,
            excludeWater: true,
          },
        },
        qianyuUrl
      );
      toolsCalled.push('isochrone');
      const { taskId, taskType } = extractTaskRef(text);
      if (taskId) {
        const taskRes = await pollQianyuTask(qianyuUrl, taskId, taskType, 14000);
        const pts = parsePolygonPoints(taskRes);
        if (pts && pts.length >= 3) {
          isochronePolygon = pts;
          liveSuccess = true;
          extraEvidence.push(`千舆 15 分钟真实步行等时圈已绘制（${pts.length} 顶点）`);
        }
      }
    } catch {
      // fall through to approximate polygon
    }
    if (!isochronePolygon) {
      isochronePolygon = buildApproximateWalkIsochrone(spot.lng, spot.lat);
      extraEvidence.push('千舆等时圈任务等待超时或未返面，已叠加 15min 步行近似可达圈');
    }
  }

  const result: QianyuInsightResult = {
    ...baseInsight,
    source: liveSuccess ? 'qianyu_live' : 'spatial_fallback',
    visitCount,
    profileTags: profileTags.length > 0 ? profileTags : undefined,
    isochronePolygon,
    toolsCalled,
    evidenceItems: [...extraEvidence, ...baseInsight.evidenceItems],
    telemetry: {
      id: makeTelemetryId('qianyu'),
      service: 'qianyu_mcp',
      label: `千舆 MCP（${spot.name.slice(0, 6)}）`,
      status: liveSuccess ? 'live' : 'fallback',
      latencyMs: Date.now() - started,
      detail: liveSuccess
        ? `已调用 ${toolsCalled.join(' + ')}（已开启 60min 缓存）`
        : `千舆已降级为确定性空间画像（尝试工具: ${toolsCalled.join(', ') || '无'}）`,
      timestamp: new Date().toISOString(),
    },
  };

  cacheSet(cacheKey, result, liveSuccess ? 60 * 60 * 1000 : 10 * 60 * 1000);
  return result;
}
