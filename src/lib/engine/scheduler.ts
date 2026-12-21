import { BUSINESS_PROFILES, TIME_SLOTS, VENUE_TYPE_LABEL } from '@/data/presets';
import {
  BusinessProfile,
  BusinessType,
  CandidateSpot,
  EvidenceTrace,
  HourlyTidalPoint,
  RoiParams,
  ScheduledStop,
  ScheduleKpis,
  ScoreBreakdown,
  StopFinancials,
  TimeSlotId,
  WeatherSnapshot,
} from '@/types/popup';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 计算两个 GCJ-02 经纬度之间的球面距离（km）
 */
export function haversineKm(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return round1(2 * R * Math.asin(Math.sqrt(h)) * 1.28); // 乘以 1.28 近似城市路网绕行系数
}

/**
 * 根据路网距离估算驾车耗时（分钟）
 */
export function estimateDriveMinutes(distanceKm: number): number {
  if (distanceKm <= 0.1) return 0;
  // 城市平均通行时速约 24km/h + 起步停靠 4 分钟
  return Math.max(4, Math.round((distanceKm / 24) * 60 + 4));
}

/**
 * 计算某点位在指定时段内的平均潮汐指数（0 - 100）
 */
export function getSlotTidalIndex(spot: CandidateSpot, slotId: TimeSlotId): number {
  const slotMeta = TIME_SLOTS.find((s) => s.id === slotId)!;
  const vals = slotMeta.hours.map((h) => spot.tidalProfile[h] ?? 40);
  const sum = vals.reduce((acc, v) => acc + v, 0);
  return round1(sum / vals.length);
}

/**
 * 确定性单点评分算子（零随机）
 */
export function scoreCandidateForSlot(
  spot: CandidateSpot,
  slotId: TimeSlotId,
  profile: BusinessProfile,
  weatherIsRainy: boolean,
  transferDurationMin: number
): ScoreBreakdown {
  const avgTidal = getSlotTidalIndex(spot, slotId);
  const tidalScore = round1(clamp((avgTidal / 100) * 45, 0, 45));

  const affinity = profile.venueAffinity[slotId][spot.venueType] ?? 0.5;
  const audienceFitScore = round1(clamp(affinity * 25, 0, 25));

  const competitionPenalty = round1(
    clamp(spot.competitorCount * profile.competitionPenaltyPerSpot, 0, 20)
  );

  // 转场 10 分钟内无惩罚，超过部分每分钟扣 0.38 分，上限 15
  const transferPenalty = round1(
    clamp(Math.max(0, transferDurationMin - 10) * 0.38, 0, 15)
  );

  let weatherAdjustment = 0;
  if (weatherIsRainy) {
    if (spot.indoorCapable) {
      weatherAdjustment = 12;
    } else {
      const outdoorFactor =
        spot.venueType === 'park_waterfront'
          ? 1.15
          : spot.venueType === 'night_market'
            ? 1.05
            : 0.92;
      weatherAdjustment = round1(
        clamp(-24 * profile.weatherSensitivity * outdoorFactor, -28, -12)
      );
    }
  } else if (spot.indoorCapable) {
    // 晴天室内点位轻微降低露天打卡弹性，避免晴天也霸榜
    weatherAdjustment = -2;
  }

  const rawTotal =
    tidalScore + audienceFitScore - competitionPenalty - transferPenalty + weatherAdjustment + 20;
  // 加 +20 基础校准基准，使得优质推荐落在 75-96 区间，暴雨露天显著跌落到 45-62
  const totalScore = round1(clamp(rawTotal, 0, 100));

  return {
    tidalScore,
    audienceFitScore,
    competitionPenalty,
    transferPenalty,
    weatherAdjustment,
    totalScore,
  };
}

/**
 * 确定性单段财务与备货精算
 */
export function computeStopFinancials(
  spot: CandidateSpot,
  slotId: TimeSlotId,
  score: ScoreBreakdown,
  profile: BusinessProfile,
  roiParams: RoiParams,
  transferKm: number,
  weatherIsRainy: boolean,
  stockScale = 1
): StopFinancials {
  const avgTidal = getSlotTidalIndex(spot, slotId);
  const slotWeight = slotId === 'morning' ? 0.3 : slotId === 'afternoon' ? 0.36 : 0.34;
  const weatherTrafficFactor = weatherIsRainy
    ? spot.indoorCapable
      ? 1.18 // 雨天避雨客流向商场室内中庭集中
      : Math.max(0.32, 1 - 0.55 * profile.weatherSensitivity)
    : 1.0;

  const estimatedExposure = Math.round(
    spot.baseTraffic * slotWeight * (avgTidal / 85) * weatherTrafficFactor
  );

  // 竞品越密，自身转化率折减越高
  const competitionRetention = clamp(1 - spot.competitorCount * 0.025, 0.62, 1.0);
  const affinity = profile.venueAffinity[slotId][spot.venueType] ?? 0.6;
  const effectiveConversion =
    profile.baseConversionRate[slotId] *
    (0.65 + 0.5 * affinity) *
    competitionRetention *
    (0.85 + (score.totalScore / 100) * 0.25);

  const theoreticalOrders = Math.max(12, Math.round(estimatedExposure * effectiveConversion));
  const scaledCap = Math.max(10, Math.floor(roiParams.maxDailyStock * slotWeight * stockScale));
  const recommendedStock = Math.min(theoreticalOrders, scaledCap);

  // 实际销售单量受建议备货量约束
  const realizedOrders = Math.min(theoreticalOrders, recommendedStock);
  const revenue = Math.round(realizedOrders * roiParams.avgTicket);
  const grossProfit = Math.round(revenue * roiParams.grossMargin);
  const transferCost = Math.round(transferKm * roiParams.costPerKm);
  const allocatedFixedCost = Math.round(roiParams.fixedDailyCost * slotWeight);
  const netProfit = Math.round(grossProfit - transferCost - allocatedFixedCost);

  return {
    estimatedExposure,
    estimatedOrders: theoreticalOrders,
    recommendedStock,
    revenue,
    grossProfit,
    transferCost,
    allocatedFixedCost,
    netProfit,
  };
}

export interface RouteEdge {
  distanceKm: number;
  durationMin: number;
  polyline: [number, number][];
  source: 'live' | 'cached' | 'estimated';
}

export interface BuildScheduleOptions {
  candidates: CandidateSpot[];
  businessType: BusinessType;
  weather: WeatherSnapshot;
  roiParams?: Partial<RoiParams>;
  pinnedStops?: Partial<Record<TimeSlotId, string>>;
  routeLookup?: Map<string, RouteEdge>;
}

export function routeEdgeKey(fromId: string, toId: string): string {
  return `${fromId}__${toId}`;
}

export function buildDailySchedule(options: BuildScheduleOptions): {
  stops: ScheduledStop[];
  kpis: ScheduleKpis;
  hourlyTidal: HourlyTidalPoint[];
  evidence: EvidenceTrace;
  roiParams: RoiParams;
} {
  const profile = BUSINESS_PROFILES[options.businessType];
  const roiParams: RoiParams = {
    ...profile.defaultRoi,
    ...(options.roiParams ?? {}),
  };

  const candidates = options.candidates;
  const routeLookup = options.routeLookup ?? new Map<string, RouteEdge>();
  const pinnedStops = options.pinnedStops ?? {};
  const weatherIsRainy = options.weather.isRainy;

  const getEdge = (prev: CandidateSpot | null, curr: CandidateSpot): RouteEdge => {
    if (!prev) {
      return {
        distanceKm: 0,
        durationMin: 0,
        polyline: [],
        source: 'estimated',
      };
    }
    const existing = routeLookup.get(routeEdgeKey(prev.id, curr.id));
    if (existing) return existing;
    const distanceKm = haversineKm([prev.lng, prev.lat], [curr.lng, curr.lat]);
    return {
      distanceKm,
      durationMin: estimateDriveMinutes(distanceKm),
      polyline: [
        [prev.lng, prev.lat],
        [curr.lng, curr.lat],
      ],
      source: 'estimated',
    };
  };

  const chosenSpots: CandidateSpot[] = [];
  const chosenIds = new Set<string>();
  const rawStops: Array<{
    slotMeta: (typeof TIME_SLOTS)[number];
    spot: CandidateSpot;
    pinned: boolean;
    score: ScoreBreakdown;
    edge: RouteEdge;
    alternatives: ScheduledStop['alternatives'];
    planBNote?: string;
  }> = [];

  for (const slotMeta of TIME_SLOTS) {
    const prevSpot = chosenSpots.length > 0 ? chosenSpots[chosenSpots.length - 1] : null;
    const pinnedId = pinnedStops[slotMeta.id];
    const pinnedSpot = pinnedId ? candidates.find((c) => c.id === pinnedId) : undefined;

    const scoredPool = candidates
      .filter((c) => !chosenIds.has(c.id))
      .map((spot) => {
        const edge = getEdge(prevSpot, spot);
        const score = scoreCandidateForSlot(
          spot,
          slotMeta.id,
          profile,
          weatherIsRainy,
          edge.durationMin
        );
        return { spot, edge, score };
      })
      .sort((a, b) => b.score.totalScore - a.score.totalScore || a.spot.id.localeCompare(b.spot.id));

    let picked = pinnedSpot
      ? (() => {
          const found = scoredPool.find((item) => item.spot.id === pinnedSpot.id);
          if (found) return found;
          const edge = getEdge(prevSpot, pinnedSpot);
          return {
            spot: pinnedSpot,
            edge,
            score: scoreCandidateForSlot(
              pinnedSpot,
              slotMeta.id,
              profile,
              weatherIsRainy,
              edge.durationMin
            ),
          };
        })()
      : scoredPool[0];

    if (!picked && candidates.length > 0) {
      const fallbackSpot = candidates[0];
      const edge = getEdge(prevSpot, fallbackSpot);
      picked = {
        spot: fallbackSpot,
        edge,
        score: scoreCandidateForSlot(fallbackSpot, slotMeta.id, profile, weatherIsRainy, edge.durationMin),
      };
    }

    chosenSpots.push(picked.spot);
    chosenIds.add(picked.spot.id);

    const alternatives = scoredPool
      .filter((item) => item.spot.id !== picked.spot.id)
      .slice(0, 3)
      .map((item) => ({
        spot: item.spot,
        score: item.score,
        estimatedNetProfit: computeStopFinancials(
          item.spot,
          slotMeta.id,
          item.score,
          profile,
          roiParams,
          item.edge.distanceKm,
          weatherIsRainy
        ).netProfit,
      }));

    let planBNote: string | undefined;
    if (weatherIsRainy && picked.spot.indoorCapable) {
      planBNote = `已自动启用避雨 Plan B：${options.weather.condition}环境下切换至室内商业载体，保障客流转化与设备安全。`;
    } else if (weatherIsRainy && !picked.spot.indoorCapable) {
      planBNote = `当前为降雨天气，但该点位为露天场景（已按锁定或候选池约束保留），建议备好防雨棚或切换室内点。`;
    }

    rawStops.push({
      slotMeta,
      spot: picked.spot,
      pinned: Boolean(pinnedSpot && picked.spot.id === pinnedSpot.id),
      score: picked.score,
      edge: picked.edge,
      alternatives,
      planBNote,
    });
  }

  // 第一轮计算理论备货总量，确保三段建议备货合计严格 <= maxDailyStock
  const draftFinancials = rawStops.map((rs) =>
    computeStopFinancials(
      rs.spot,
      rs.slotMeta.id,
      rs.score,
      profile,
      roiParams,
      rs.edge.distanceKm,
      weatherIsRainy,
      1.35 // 允许高潜力时段吃满更高份额，后续统一按总量等比缩放
    )
  );
  const rawTotalStock = draftFinancials.reduce((sum, f) => sum + f.estimatedOrders, 0);
  const stockAllocRatio = rawTotalStock > roiParams.maxDailyStock ? roiParams.maxDailyStock / rawTotalStock : 1;

  // 按等比分配且确保整数加总 <= maxDailyStock
  let remainingStock = roiParams.maxDailyStock;
  const stops: ScheduledStop[] = rawStops.map((rs, idx) => {
    const slotWeight = rs.slotMeta.id === 'morning' ? 0.3 : rs.slotMeta.id === 'afternoon' ? 0.36 : 0.34;
    const baseFin = draftFinancials[idx];
    const targetStock =
      idx === rawStops.length - 1
        ? Math.min(baseFin.estimatedOrders, remainingStock)
        : Math.min(baseFin.estimatedOrders, Math.floor(baseFin.estimatedOrders * stockAllocRatio), remainingStock);
    const recommendedStock = Math.max(0, targetStock);
    remainingStock -= recommendedStock;

    const realizedOrders = Math.min(baseFin.estimatedOrders, recommendedStock);
    const revenue = Math.round(realizedOrders * roiParams.avgTicket);
    const grossProfit = Math.round(revenue * roiParams.grossMargin);
    const transferCost = Math.round(rs.edge.distanceKm * roiParams.costPerKm);
    const allocatedFixedCost = Math.round(roiParams.fixedDailyCost * slotWeight);
    const netProfit = Math.round(grossProfit - transferCost - allocatedFixedCost);

    const financials: StopFinancials = {
      estimatedExposure: baseFin.estimatedExposure,
      estimatedOrders: baseFin.estimatedOrders,
      recommendedStock,
      revenue,
      grossProfit,
      transferCost,
      allocatedFixedCost,
      netProfit,
    };

    return {
      slotId: rs.slotMeta.id,
      slotLabel: rs.slotMeta.label,
      timeRange: rs.slotMeta.timeRange,
      color: rs.slotMeta.color,
      spot: rs.spot,
      pinned: rs.pinned,
      score: rs.score,
      transferFromPrevKm: rs.edge.distanceKm,
      transferFromPrevMin: rs.edge.durationMin,
      transferPolyline: rs.edge.polyline,
      routeSource: rs.edge.source,
      financials,
      alternatives: rs.alternatives,
      planBNote: rs.planBNote,
    };
  });

  const kpis: ScheduleKpis = {
    totalNetProfit: stops.reduce((s, x) => s + x.financials.netProfit, 0),
    totalRevenue: stops.reduce((s, x) => s + x.financials.revenue, 0),
    totalExposure: stops.reduce((s, x) => s + x.financials.estimatedExposure, 0),
    totalOrders: stops.reduce((s, x) => s + Math.min(x.financials.estimatedOrders, x.financials.recommendedStock), 0),
    totalStock: stops.reduce((s, x) => s + x.financials.recommendedStock, 0),
    totalTransferKm: round1(stops.reduce((s, x) => s + x.transferFromPrevKm, 0)),
    totalTransferMin: stops.reduce((s, x) => s + x.transferFromPrevMin, 0),
    avgScore: round1(stops.reduce((s, x) => s + x.score.totalScore, 0) / Math.max(1, stops.length)),
    indoorStopsCount: stops.filter((s) => s.spot.indoorCapable).length,
  };

  // 生成 24 小时综合潮汐曲线
  const [mSpot, aSpot, eSpot] = stops;
  const hourlyTidal: HourlyTidalPoint[] = Array.from({ length: 24 }, (_, hour) => {
    const mVal = mSpot?.spot.tidalProfile[hour] ?? 0;
    const aVal = aSpot?.spot.tidalProfile[hour] ?? 0;
    const eVal = eSpot?.spot.tidalProfile[hour] ?? 0;
    let activeSlot: TimeSlotId | 'off' = 'off';
    let combined = Math.round(Math.max(mVal, aVal, eVal) * 0.45);
    if (TIME_SLOTS[0].hours.includes(hour)) {
      activeSlot = 'morning';
      combined = mVal;
    } else if (TIME_SLOTS[1].hours.includes(hour)) {
      activeSlot = 'afternoon';
      combined = aVal;
    } else if (TIME_SLOTS[2].hours.includes(hour)) {
      activeSlot = 'evening';
      combined = eVal;
    }
    return {
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      morningSpot: mVal,
      afternoonSpot: aVal,
      eveningSpot: eVal,
      combined,
      activeSlot,
    };
  });

  // 生成三层结构化证据链
  const anyLiveCompetitor = candidates.some((c) => c.competitorSource === 'live');
  const anyLiveRoute = stops.some((s) => s.routeSource === 'live');
  const dataLayer: EvidenceTrace['dataLayer'] = [
    {
      label: '城市天气与应急模式',
      value: `${options.weather.city} · ${options.weather.condition} ${options.weather.temperature}℃${options.weather.isRainy ? '（触发避雨模式）' : ''}`,
      source: options.weather.source,
    },
    {
      label: '候选空间锚点池',
      value: `共评估 ${candidates.length} 个合法商业载体（含 ${candidates.filter((c) => c.indoorCapable).length} 个室内避雨 Plan B）`,
      source: anyLiveCompetitor ? 'live' : 'preset',
    },
    {
      label: '同业竞品密度扫描（500m）',
      value: `搜索关键词「${profile.competitorKeyword}」，平均竞品 ${round1(candidates.reduce((s, c) => s + c.competitorCount, 0) / Math.max(1, candidates.length))} 家`,
      source: anyLiveCompetitor ? 'live' : 'preset',
    },
    {
      label: '早→午→晚转场路网',
      value: `全天转场 ${kpis.totalTransferKm} km / 约 ${kpis.totalTransferMin} 分钟`,
      source: anyLiveRoute ? 'live' : 'preset',
    },
  ];

  const computeLayer: EvidenceTrace['computeLayer'] = stops.map((st) => ({
    slotId: st.slotId,
    slotLabel: `${st.slotLabel} · ${st.spot.name}`,
    formula: '总分 = clamp(0, 100, 20 + 潮汐分 + 客群契合 - 竞品折减 - 转场折减 + 天气修正)',
    inputs: `20 + ${st.score.tidalScore} + ${st.score.audienceFitScore} - ${st.score.competitionPenalty} - ${st.score.transferPenalty} + (${st.score.weatherAdjustment})`,
    result: `${st.score.totalScore} 分 ｜ 建议备货 ${st.financials.recommendedStock}${profile.stockUnit} ｜ 预估净利 ¥${st.financials.netProfit}`,
  }));

  const businessLayer: string[] = [
    weatherIsRainy
      ? `受降雨/暴雨影响，调度引擎自动将露天点位替换为 ${kpis.indoorStopsCount}/3 个室内避雨商业载体，避免露天客流断崖下跌。`
      : `晴好天气下，路线串联「${VENUE_TYPE_LABEL[stops[0].spot.venueType]} → ${VENUE_TYPE_LABEL[stops[1].spot.venueType]} → ${VENUE_TYPE_LABEL[stops[2].spot.venueType]}」，精准吃满三波潮汐高峰。`,
    `全天备货严格控制在上限 ${roiParams.maxDailyStock}${profile.stockUnit} 内（实际分配 ${kpis.totalStock}${profile.stockUnit}），预计实现营收 ¥${kpis.totalRevenue}、净利 ¥${kpis.totalNetProfit}。`,
    `若需实地考察或直接出摊，点击左下「一键生成高德专属出摊地图」，通过高德 MCP 2.0 同步至手机高德 App 按序导航。`,
  ];

  return {
    stops,
    kpis,
    hourlyTidal,
    evidence: {
      dataLayer,
      computeLayer,
      businessLayer,
    },
    roiParams,
  };
}
