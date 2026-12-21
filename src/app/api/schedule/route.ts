import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BUSINESS_PROFILES, PRESET_CITIES } from '@/data/presets';
import {
  discoverCityCandidates,
  enrichCompetitorsForSpots,
  geocodeCityCenter,
  getCityWeather,
  getDrivingRouteEdge,
} from '@/lib/amap/webApi';
import { buildDailySchedule, RouteEdge, routeEdgeKey } from '@/lib/engine/scheduler';
import { ApiTelemetryItem, CandidateSpot, ScheduleResponse, TimeSlotId } from '@/types/popup';

const RequestSchema = z.object({
  city: z.string().min(1).max(40).default('上海'),
  businessType: z.enum(['coffee_truck', 'trunk_market', 'brand_popup', 'night_food']).default('coffee_truck'),
  weatherMode: z.enum(['live', 'clear', 'rain_storm']).default('live'),
  roiParams: z
    .object({
      avgTicket: z.number().min(5).max(2000).optional(),
      grossMargin: z.number().min(0.1).max(0.95).optional(),
      maxDailyStock: z.number().min(20).max(2000).optional(),
      fixedDailyCost: z.number().min(0).max(20000).optional(),
      costPerKm: z.number().min(0).max(100).optional(),
    })
    .optional(),
  pinnedStops: z
    .object({
      morning: z.string().optional(),
      afternoon: z.string().optional(),
      evening: z.string().optional(),
    })
    .optional(),
});

function normalizeCityName(raw: string): string {
  return raw.trim().replace(/市$/, '');
}

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = RequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request', details: parsed.error.flatten() }, { status: 400 });
    }

    const { businessType, weatherMode, roiParams, pinnedStops } = parsed.data;
    const cityName = normalizeCityName(parsed.data.city);
    const profile = BUSINESS_PROFILES[businessType];
    const preset = PRESET_CITIES[cityName];
    const telemetry: ApiTelemetryItem[] = [];

    let center: [number, number];
    let adcode: string;
    let resolvedCity: string;
    let candidates: CandidateSpot[];

    if (preset) {
      center = preset.center;
      adcode = preset.adcode;
      resolvedCity = preset.city;
      candidates = preset.spots;
    } else {
      const geo = await geocodeCityCenter(cityName);
      center = geo.center;
      adcode = geo.adcode;
      resolvedCity = geo.normalizedCity;
      if (geo.telemetry) telemetry.push(geo.telemetry);

      const discovered = await discoverCityCandidates(resolvedCity, profile);
      candidates = discovered.spots;
      telemetry.push(discovered.telemetry);
    }

    // 并行拉取实时天气与 500m 周边竞品密度
    const [weatherRes, compRes] = await Promise.all([
      getCityWeather(resolvedCity, weatherMode, adcode),
      enrichCompetitorsForSpots(candidates, profile.competitorKeyword),
    ]);
    telemetry.push(weatherRes.telemetry, compRes.telemetry);
    candidates = compRes.spots;

    // 初步确定性选出最优三段点位
    const firstPass = buildDailySchedule({
      candidates,
      businessType,
      weather: weatherRes.weather,
      roiParams,
      pinnedStops: pinnedStops as Partial<Record<TimeSlotId, string>>,
    });

    // 为实际选出的 早→午、午→晚 两段调用高德真实驾车路线规划
    const [m, a, e] = firstPass.stops;
    const routeLookup = new Map<string, RouteEdge>();
    if (m && a && e) {
      const [edgeMA, edgeAE] = await Promise.all([
        getDrivingRouteEdge(m.spot, a.spot),
        getDrivingRouteEdge(a.spot, e.spot),
      ]);
      routeLookup.set(routeEdgeKey(m.spot.id, a.spot.id), edgeMA.edge);
      routeLookup.set(routeEdgeKey(a.spot.id, e.spot.id), edgeAE.edge);
      telemetry.push(edgeMA.telemetry, edgeAE.telemetry);
    }

    // 使用真实路网距离/耗时回填并执行最终确定性重算
    const finalPass = buildDailySchedule({
      candidates,
      businessType,
      weather: weatherRes.weather,
      roiParams,
      pinnedStops: pinnedStops as Partial<Record<TimeSlotId, string>>,
      routeLookup,
    });

    const response: ScheduleResponse = {
      city: resolvedCity,
      adcode,
      center,
      isPresetCity: Boolean(preset),
      businessType,
      weather: weatherRes.weather,
      roiParams: finalPass.roiParams,
      stops: finalPass.stops,
      allCandidates: candidates,
      kpis: finalPass.kpis,
      hourlyTidal: finalPass.hourlyTidal,
      evidence: finalPass.evidence,
      telemetry,
      generatedAt: new Date().toISOString(),
    };

    return NextResponse.json(response);
  } catch (err) {
    return NextResponse.json(
      { error: 'Schedule generation failed', message: (err as Error).message },
      { status: 500 }
    );
  }
}
