import { BUSINESS_PROFILES, TIME_SLOTS, VENUE_TYPE_LABEL } from '@/data/presets';
import {
  BusinessProfile,
  BusinessType,
  CandidateSpot,
  EvidenceTrace,
  HourlyTidalPoint,
  RoiParams,
  RouteQuality,
  ScheduledStop,
  ScheduleKpis,
  ScoreBreakdown,
  StopFinancials,
  TimeSlotId,
  TmcSegment,
  WeatherSnapshot,
} from '@/types/popup';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 计算两个 GCJ-02 经纬度之间的城市路网近似距离（km）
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
  return round1(2 * R * Math.asin(Math.sqrt(h)) * 1.28);
}

/**
 * 根据路网距离估算驾车耗时（分钟）
 */
export function estimateDriveMinutes(distanceKm: number): number {
  if (distanceKm <= 0.1) return 0;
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
 * 计算早→午→晚三段组合的折返与超距惩罚
 */
export function computeBacktrackPenalty(
  m: CandidateSpot,
  a: CandidateSpot,
  e: CandidateSpot
): { penalty: number; zigzagRatio: number; totalKm: number } {
  const dMA = haversineKm([m.lng, m.lat], [a.lng, a.lat]);
  const dAE = haversineKm([a.lng, a.lat], [e.lng, e.lat]);
  const dME = haversineKm([m.lng, m.lat], [e.lng, e.lat]);
  const totalKm = round1(dMA + dAE);
  const zigzagRatio = totalKm <= 0.5 ? 1 : round2(clamp(dME / totalKm, 0, 1));

  let penalty = 0;
  // 总路程超过 26km 按超距扣分，避免早晚跨半个城市空驶
  if (totalKm > 26) {
    penalty += (totalKm - 26) * 0.45;
  }
  // 明显往返折返（起点到终点直达远小于经午后绕行）施加额外折返惩罚
  if (totalKm > 8 && zigzagRatio < 0.42) {
    penalty += (0.42 - zigzagRatio) * 34;
  }

  return {
    penalty: round1(clamp(penalty, 0, 14)),
    zigzagRatio,
    totalKm,
  };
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
    weatherAdjustment = -2;
  }

  const rawTotal =
    tidalScore + audienceFitScore - competitionPenalty - transferPenalty + weatherAdjustment + 20;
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
      ? 1.18
      : Math.max(0.32, 1 - 0.55 * profile.weatherSensitivity)
    : 1.0;

  const estimatedExposure = Math.round(
    spot.baseTraffic * slotWeight * (avgTidal / 85) * weatherTrafficFactor
  );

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
  tmcSegments?: TmcSegment[];
  trafficLights?: number;
  tolls?: number;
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
  routeQuality: RouteQuality;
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

  // 为每个时段预选 Top-6 候选（若锁定则固定为锁定点）
  const getPoolForSlot = (slotId: TimeSlotId): CandidateSpot[] => {
    const pinnedId = pinnedStops[slotId];
    if (pinnedId) {
      const pinnedSpot = candidates.find((c) => c.id === pinnedId);
      if (pinnedSpot) return [pinnedSpot];
    }
    return [...candidates]
      .sort((a, b) => {
        const sa = scoreCandidateForSlot(a, slotId, profile, weatherIsRainy, 0).totalScore;
        const sb = scoreCandidateForSlot(b, slotId, profile, weatherIsRainy, 0).totalScore;
        return sb - sa || a.id.localeCompare(b.id);
      })
      .slice(0, 6);
  };

  const mPool = getPoolForSlot('morning');
  const aPool = getPoolForSlot('afternoon');
  const ePool = getPoolForSlot('evening');

  // 全局 (m, a, e) 三段联合最优搜索 + 防折返惩罚
  let bestCombo: {
    m: CandidateSpot;
    a: CandidateSpot;
    e: CandidateSpot;
    jointScore: number;
    backtrackPenalty: number;
  } | null = null;

  for (const m of mPool) {
    const sm = scoreCandidateForSlot(m, 'morning', profile, weatherIsRainy, 0).totalScore;
    for (const a of aPool) {
      if (a.id === m.id && candidates.length >= 2) continue;
      const edgeMA = getEdge(m, a);
      const sa = scoreCandidateForSlot(a, 'afternoon', profile, weatherIsRainy, edgeMA.durationMin).totalScore;
      for (const e of ePool) {
        if ((e.id === m.id || e.id === a.id) && candidates.length >= 3) continue;
        const edgeAE = getEdge(a, e);
        const se = scoreCandidateForSlot(e, 'evening', profile, weatherIsRainy, edgeAE.durationMin).totalScore;
        const { penalty } = computeBacktrackPenalty(m, a, e);
        const jointScore = sm + sa + se - penalty;

        if (
          !bestCombo ||
          jointScore > bestCombo.jointScore + 1e-6 ||
          (Math.abs(jointScore - bestCombo.jointScore) <= 1e-6 &&
            `${m.id}|${a.id}|${e.id}` < `${bestCombo.m.id}|${bestCombo.a.id}|${bestCombo.e.id}`)
        ) {
          bestCombo = { m, a, e, jointScore, backtrackPenalty: penalty };
        }
      }
    }
  }

  const chosenTuple: CandidateSpot[] = bestCombo
    ? [bestCombo.m, bestCombo.a, bestCombo.e]
    : candidates.slice(0, 3);

  const rawStops = TIME_SLOTS.map((slotMeta, idx) => {
    const prevSpot = idx > 0 ? chosenTuple[idx - 1] : null;
    const spot = chosenTuple[idx] ?? candidates[0];
    const pinnedId = pinnedStops[slotMeta.id];
    const edge = getEdge(prevSpot, spot);
    const score = scoreCandidateForSlot(spot, slotMeta.id, profile, weatherIsRainy, edge.durationMin);

    const usedOthers = new Set(chosenTuple.filter((_, i) => i !== idx).map((s) => s.id));
    const alternatives = candidates
      .filter((c) => c.id !== spot.id && !usedOthers.has(c.id))
      .map((alt) => {
        const altEdge = getEdge(prevSpot, alt);
        const altScore = scoreCandidateForSlot(
          alt,
          slotMeta.id,
          profile,
          weatherIsRainy,
          altEdge.durationMin
        );
        return {
          spot: alt,
          score: altScore,
          estimatedNetProfit: computeStopFinancials(
            alt,
            slotMeta.id,
            altScore,
            profile,
            roiParams,
            altEdge.distanceKm,
            weatherIsRainy
          ).netProfit,
        };
      })
      .sort((x, y) => y.score.totalScore - x.score.totalScore || x.spot.id.localeCompare(y.spot.id))
      .slice(0, 3);

    let planBNote: string | undefined;
    if (weatherIsRainy && spot.indoorCapable) {
      planBNote = `已自动启用避雨 Plan B：${options.weather.condition}环境下切换至室内商业载体，保障客流转化与设备安全。`;
    } else if (weatherIsRainy && !spot.indoorCapable) {
      planBNote = `当前为降雨天气，但该点位为露天场景（已按锁定或候选池约束保留），建议备好防雨棚或切换室内点。`;
    }

    return {
      slotMeta,
      spot,
      pinned: Boolean(pinnedId && spot.id === pinnedId),
      score,
      edge,
      alternatives,
      planBNote,
    };
  });

  // 财务备货统一等比缩放，确保合计严格 <= maxDailyStock
  const draftFinancials = rawStops.map((rs) =>
    computeStopFinancials(
      rs.spot,
      rs.slotMeta.id,
      rs.score,
      profile,
      roiParams,
      rs.edge.distanceKm,
      weatherIsRainy,
      1.35
    )
  );
  const rawTotalStock = draftFinancials.reduce((sum, f) => sum + f.estimatedOrders, 0);
  const stockAllocRatio = rawTotalStock > roiParams.maxDailyStock ? roiParams.maxDailyStock / rawTotalStock : 1;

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

    return {
      slotId: rs.slotMeta.id,
      slotLabel: rs.slotMeta.label,
      timeRange: rs.slotMeta.timeRange,
      color: rs.slotMeta.color,
      spot: rs.spot,
      amapPoiId: rs.spot.amapPoiId,
      pinned: rs.pinned,
      score: rs.score,
      transferFromPrevKm: rs.edge.distanceKm,
      transferFromPrevMin: rs.edge.durationMin,
      transferPolyline: rs.edge.polyline,
      tmcSegments: rs.edge.tmcSegments,
      trafficLights: rs.edge.trafficLights,
      tolls: rs.edge.tolls,
      routeSource: rs.edge.source,
      financials: {
        estimatedExposure: baseFin.estimatedExposure,
        estimatedOrders: baseFin.estimatedOrders,
        recommendedStock,
        revenue,
        grossProfit,
        transferCost,
        allocatedFixedCost,
        netProfit,
      },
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

  // 计算路线合理性评级（基于真实总转场里程与起终点直达比）
  const [mStop, , eStop] = stops;
  const directME =
    mStop && eStop ? haversineKm([mStop.spot.lng, mStop.spot.lat], [eStop.spot.lng, eStop.spot.lat]) : 0;
  const zigzagRatio =
    kpis.totalTransferKm <= 0.5 ? 1 : round2(clamp(directME / kpis.totalTransferKm, 0, 1));
  const rating: RouteQuality['rating'] =
    zigzagRatio >= 0.65 && kpis.totalTransferKm <= 28
      ? '极佳'
      : zigzagRatio >= 0.42 && kpis.totalTransferKm <= 38
        ? '合理'
        : '略绕行';
  const routeQuality: RouteQuality = {
    zigzagRatio,
    rating,
    note:
      rating === '极佳'
        ? `全局联合寻优确认：早→午→晚呈顺向推进（顺路度 ${Math.round(zigzagRatio * 100)}%），几乎无空驶折返。`
        : rating === '合理'
          ? `总转场 ${kpis.totalTransferKm} km（顺路度 ${Math.round(zigzagRatio * 100)}%），兼顾各段高潮汐收益与路网可达性。`
          : `当前组合存在一定往返折返（顺路度 ${Math.round(zigzagRatio * 100)}%），建议点击某段切换更顺路的备选点。`,
  };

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
      label: '早→午→晚高德路网与合理性',
      value: `总转场 ${kpis.totalTransferKm} km / ${kpis.totalTransferMin} 分钟 · 路线评级：${routeQuality.rating}（顺路度 ${Math.round(routeQuality.zigzagRatio * 100)}%）`,
      source: anyLiveRoute ? 'live' : 'preset',
    },
  ];

  const computeLayer: EvidenceTrace['computeLayer'] = stops.map((st) => ({
    slotId: st.slotId,
    slotLabel: `${st.slotLabel} · ${st.spot.name}`,
    formula: '联合目标 = Σ(20 + 潮汐分 + 客群契合 - 竞品折减 - 转场折减 + 天气修正) - 折返惩罚',
    inputs: `20 + ${st.score.tidalScore} + ${st.score.audienceFitScore} - ${st.score.competitionPenalty} - ${st.score.transferPenalty} + (${st.score.weatherAdjustment})`,
    result: `${st.score.totalScore} 分 ｜ 建议备货 ${st.financials.recommendedStock}${profile.stockUnit} ｜ 预估净利 ¥${st.financials.netProfit}`,
  }));

  const businessLayer: string[] = [
    routeQuality.note,
    weatherIsRainy
      ? `受降雨/暴雨影响，调度引擎自动将露天点位替换为 ${kpis.indoorStopsCount}/3 个室内避雨商业载体，避免露天客流断崖下跌。`
      : `晴好天气下，路线串联「${VENUE_TYPE_LABEL[stops[0].spot.venueType]} → ${VENUE_TYPE_LABEL[stops[1].spot.venueType]} → ${VENUE_TYPE_LABEL[stops[2].spot.venueType]}」，精准吃满三波潮汐高峰。`,
    `全天备货严格控制在上限 ${roiParams.maxDailyStock}${profile.stockUnit} 内（实际分配 ${kpis.totalStock}${profile.stockUnit}），预计营收 ¥${kpis.totalRevenue}、净利 ¥${kpis.totalNetProfit}。`,
  ];

  return {
    stops,
    kpis,
    routeQuality,
    hourlyTidal,
    evidence: {
      dataLayer,
      computeLayer,
      businessLayer,
    },
    roiParams,
  };
}
