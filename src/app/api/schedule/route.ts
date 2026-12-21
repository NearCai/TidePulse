import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { PRESET_CITIES } from '@/data/presets';
import {
  discoverCityCandidates,
  enrichCompetitorsForSpots,
  geocodeCityCenter,
  getCityWeather,
  getDrivingRouteEdge,
} from '@/lib/amap/webApi';
import { buildDailySchedule, resolveBusinessProfile, RouteEdge, routeEdgeKey } from '@/lib/engine/scheduler';
import {
  ApiTelemetryItem,
  BusinessProfile,
  CandidateSpot,
  DayType,
  RouteStrategy,
  ScheduleResponse,
  TimeSlotId,
} from '@/types/popup';

const RequestSchema = z.object({
  city: z.string().min(1).max(40).default('上海'),
  businessType: z
    .enum(['coffee_truck', 'trunk_market', 'brand_popup', 'night_food', 'custom'])
    .default('coffee_truck'),
  customProfile: z.any().optional(),
  dayType: z.enum(['workday', 'holiday']).default('workday'),
  weatherMode: z.enum(['live', 'clear', 'rain_storm']).default('live'),
  routeStrategy: z.enum(['32', '38', '33', '34']).default('32'),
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

    const { businessType, weatherMode, routeStrategy, roiParams, pinnedStops, dayType } = parsed.data;
    const customProfile =
      businessType === 'custom' && parsed.data.customProfile?.venueAffinity
        ? (parsed.data.customProfile as BusinessProfile)
        : undefined;
    const profile = resolveBusinessProfile(businessType, customProfile);
    const cityName = normalizeCityName(parsed.data.city);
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

    const [weatherRes, compRes] = await Promise.all([
      getCityWeather(resolvedCity, weatherMode, adcode),
      enrichCompetitorsForSpots(candidates, profile.competitorKeyword),
    ]);
    telemetry.push(weatherRes.telemetry, compRes.telemetry);
    candidates = compRes.spots;

    // 第一轮：全局三段联合最优（含工作日/节假日系数与防折返惩罚）
    const firstPass = buildDailySchedule({
      candidates,
      businessType,
      customProfile,
      dayType: dayType as DayType,
      weather: weatherRes.weather,
      roiParams,
      pinnedStops: pinnedStops as Partial<Record<TimeSlotId, string>>,
    });

    const [m, a, e] = firstPass.stops;
    const routeLookup = new Map<string, RouteEdge>();
    if (m && a && e) {
      const [edgeMA, edgeAE] = await Promise.all([
        getDrivingRouteEdge(m.spot, a.spot, routeStrategy as RouteStrategy),
        getDrivingRouteEdge(a.spot, e.spot, routeStrategy as RouteStrategy),
      ]);
      routeLookup.set(routeEdgeKey(m.spot.id, a.spot.id), edgeMA.edge);
      routeLookup.set(routeEdgeKey(a.spot.id, e.spot.id), edgeAE.edge);
      telemetry.push(edgeMA.telemetry, edgeAE.telemetry);
    }

    const finalPass = buildDailySchedule({
      candidates,
      businessType,
      customProfile,
      dayType: dayType as DayType,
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
      activeProfile: finalPass.activeProfile,
      dayType: finalPass.dayType,
      routeStrategy: routeStrategy as RouteStrategy,
      routeQuality: finalPass.routeQuality,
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
