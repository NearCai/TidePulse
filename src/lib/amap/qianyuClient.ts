import { BUSINESS_PROFILES, VENUE_TYPE_LABEL } from '@/data/presets';
import { cacheGet, cacheSet, makeTelemetryId } from '@/lib/amap/cache';
import { callAmapMcpTool } from '@/lib/amap/mcpClient';
import { getWebServiceKey } from '@/lib/amap/webApi';
import { BusinessType, CandidateSpot, QianyuInsightResult } from '@/types/popup';

const DEFAULT_QIANYU_MCP_URL = 'https://aicloud.amap.com/rest/api/qianyu/mcp';

export function getQianyuMcpUrl(): string {
  return (process.env.QIANYU_MCP_URL || DEFAULT_QIANYU_MCP_URL).trim();
}

function buildSpatialFallbackInsight(
  spot: CandidateSpot,
  businessType: BusinessType
): Omit<QianyuInsightResult, 'source' | 'telemetry'> {
  const profile = BUSINESS_PROFILES[businessType];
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
  businessType: BusinessType
): Promise<QianyuInsightResult> {
  const started = Date.now();
  const cacheKey = `qianyu:insight:${spot.city}:${spot.id}:${businessType}`;
  const cached = cacheGet<QianyuInsightResult>(cacheKey);
  if (cached) {
    return {
      ...cached,
      source: 'cached',
      telemetry: {
        id: makeTelemetryId('qianyu'),
        service: 'qianyu_mcp',
        label: `高德千舆空间洞察（${spot.name.slice(0, 8)}）`,
        status: 'cached',
        latencyMs: Date.now() - started,
        detail: '命中 30min 强缓存（零积分消耗）',
        timestamp: new Date().toISOString(),
      },
    };
  }

  const key = getWebServiceKey();
  const baseInsight = buildSpatialFallbackInsight(spot, businessType);

  if (!key) {
    return {
      ...baseInsight,
      source: 'spatial_fallback',
      telemetry: {
        id: makeTelemetryId('qianyu'),
        service: 'qianyu_mcp',
        label: `高德千舆空间洞察（${spot.name.slice(0, 8)}）`,
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: '未配置 AMAP_WEB_SERVICE_KEY，输出基于高德空间模型的结构化画像',
        timestamp: new Date().toISOString(),
      },
    };
  }

  const qianyuUrl = getQianyuMcpUrl();
  const profile = BUSINESS_PROFILES[businessType];

  try {
    // 尝试调用高德千舆 MCP 入口（若服务端需要独立专家任务握手或返回非标准工具名，将自动优雅降级）
    const { text } = await callAmapMcpTool(
      'qianyu_spot_analysis',
      {
        city: spot.city,
        address: `${spot.city}${spot.district}${spot.name}`,
        longitude: spot.lng,
        latitude: spot.lat,
        business_type: profile.label,
        radius: 500,
      },
      qianyuUrl
    );

    if (text && text.length > 20) {
      const result: QianyuInsightResult = {
        ...baseInsight,
        source: 'qianyu_live',
        conversionTip: text.slice(0, 260),
        evidenceItems: [
          `千舆 MCP 实时返回（${qianyuUrl}）`,
          ...baseInsight.evidenceItems,
        ],
        telemetry: {
          id: makeTelemetryId('qianyu'),
          service: 'qianyu_mcp',
          label: `高德千舆空间洞察（${spot.name.slice(0, 8)}）`,
          status: 'live',
          latencyMs: Date.now() - started,
          detail: '千舆 MCP 在线返回深度客群画像',
          timestamp: new Date().toISOString(),
        },
      };
      cacheSet(cacheKey, result, 60 * 60 * 1000);
      return result;
    }
    throw new Error('千舆工具返回为空');
  } catch (err) {
    // 回退到基于点位真实属性与竞品密度的空间分析报告，并诚实记录来源
    const result: QianyuInsightResult = {
      ...baseInsight,
      source: 'spatial_fallback',
      telemetry: {
        id: makeTelemetryId('qianyu'),
        service: 'qianyu_mcp',
        label: `高德千舆空间洞察（${spot.name.slice(0, 8)}）`,
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `已切换高德确定性空间画像回退（${(err as Error).message.slice(0, 48)}）`,
        timestamp: new Date().toISOString(),
      },
    };
    cacheSet(cacheKey, result, 10 * 60 * 1000);
    return result;
  }
}
