import { describe, expect, it } from 'vitest';
import { BUSINESS_PROFILES, PRESET_CITIES } from '@/data/presets';
import { buildDailySchedule, computeBacktrackPenalty, scoreCandidateForSlot } from '@/lib/engine/scheduler';
import { BusinessProfile, CandidateSpot } from '@/types/popup';

describe('deterministic popup scheduling engine', () => {
  const shanghai = PRESET_CITIES['上海'];
  const clearWeather = {
    city: '上海',
    condition: '晴',
    temperature: 20,
    isRainy: false,
    mode: 'clear' as const,
    source: 'preset' as const,
  };
  const rainWeather = {
    city: '上海',
    condition: '中到大雨',
    temperature: 14,
    isRainy: true,
    mode: 'rain_storm' as const,
    source: 'preset' as const,
  };

  it('selects 3 distinct optimal stops for Shanghai clear day with positive profit', () => {
    const res = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      weather: clearWeather,
    });

    expect(res.stops).toHaveLength(3);
    const ids = res.stops.map((s) => s.spot.id);
    expect(new Set(ids).size).toBe(3);
    expect(res.kpis.totalNetProfit).toBeGreaterThan(0);
    expect(res.hourlyTidal).toHaveLength(24);
  });

  it('automatically switches all 3 slots to indoorCapable Plan B under rain_storm', () => {
    const res = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      weather: rainWeather,
    });

    expect(res.stops.every((s) => s.spot.indoorCapable)).toBe(true);
    expect(res.kpis.indoorStopsCount).toBe(3);
    expect(res.stops.every((s) => s.score.weatherAdjustment === 12)).toBe(true);
  });

  it('respects maxDailyStock constraint and scales netProfit monotonically with avgTicket', () => {
    const lowTicket = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      weather: clearWeather,
      roiParams: { avgTicket: 20, maxDailyStock: 120 },
    });
    const highTicket = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      weather: clearWeather,
      roiParams: { avgTicket: 42, maxDailyStock: 120 },
    });

    expect(lowTicket.kpis.totalStock).toBeLessThanOrEqual(120);
    expect(highTicket.kpis.totalStock).toBeLessThanOrEqual(120);
    expect(highTicket.kpis.totalNetProfit).toBeGreaterThan(lowTicket.kpis.totalNetProfit);
  });

  it('increases competitionPenalty smoothly and lowers totalScore when competitorCount increases', () => {
    const baseSpot = shanghai.spots[0];
    const crowdedSpot = { ...baseSpot, competitorCount: baseSpot.competitorCount + 12 };
    const profile = BUSINESS_PROFILES.coffee_truck;

    const s1 = scoreCandidateForSlot(baseSpot, 'morning', profile, false, 0, 'workday');
    const s2 = scoreCandidateForSlot(crowdedSpot, 'morning', profile, false, 0, 'workday');

    expect(s2.competitionPenalty).toBeGreaterThan(s1.competitionPenalty);
    expect(s2.competitionPenalty).toBeLessThanOrEqual(18);
    expect(s2.totalScore).toBeLessThan(s1.totalScore);
  });

  it('honors pinnedStops and recalculates downstream route and KPIs', () => {
    const targetId = 'sh-caohejing';
    const res = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      weather: clearWeather,
      pinnedStops: { morning: targetId },
    });

    expect(res.stops[0].spot.id).toBe(targetId);
    expect(res.stops[0].pinned).toBe(true);
    expect(res.stops[1].transferFromPrevKm).toBeGreaterThan(0);
    expect(res.kpis.totalTransferKm).toBeGreaterThan(0);
  });

  it('prefers non-backtracking afternoon stop over high-score far detour via global optimization', () => {
    const baseTidal = Array(24).fill(80);
    const makeSpot = (id: string, lng: number, lat: number, venueType: CandidateSpot['venueType'], comp: number): CandidateSpot => ({
      id,
      city: '测试',
      name: id,
      district: '主城',
      address: id,
      lng,
      lat,
      venueType,
      indoorCapable: false,
      tags: [],
      audienceLabel: '测试',
      parkingNote: '测试',
      complianceNote: '测试',
      baseTraffic: 3500,
      tidalProfile: baseTidal,
      competitorCount: comp,
    });

    const m = makeSpot('morning-a', 121.40, 31.20, 'office_hub', 2);
    const e = makeSpot('evening-c', 121.42, 31.20, 'night_market', 2);
    const onTheWay = makeSpot('afternoon-way', 121.41, 31.20, 'park_waterfront', 3);
    const detour = makeSpot('afternoon-detour', 121.65, 31.20, 'park_waterfront', 1);

    const backtrack = computeBacktrackPenalty(m, detour, e);
    expect(backtrack.penalty).toBeGreaterThan(8);
    expect(backtrack.zigzagRatio).toBeLessThan(0.2);

    const res = buildDailySchedule({
      candidates: [m, e, onTheWay, detour],
      businessType: 'coffee_truck',
      weather: clearWeather,
      pinnedStops: { morning: 'morning-a', evening: 'evening-c' },
    });

    expect(res.stops[1].spot.id).toBe('afternoon-way');
  });

  it('reports routeQuality rating as 极佳 or 合理 for preset cities', () => {
    const shRes = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      weather: clearWeather,
    });
    const cdRes = buildDailySchedule({
      candidates: PRESET_CITIES['成都'].spots,
      businessType: 'trunk_market',
      weather: clearWeather,
    });

    expect(['极佳', '合理']).toContain(shRes.routeQuality.rating);
    expect(['极佳', '合理']).toContain(cdRes.routeQuality.rating);
    expect(shRes.routeQuality.zigzagRatio).toBeGreaterThan(0);
    expect(shRes.routeQuality.zigzagRatio).toBeLessThanOrEqual(1);
  });

  it('shifts away from office_hub during holiday mode and updates 24h tidal curve', () => {
    const workdayRes = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      dayType: 'workday',
      weather: clearWeather,
    });
    const holidayRes = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'coffee_truck',
      dayType: 'holiday',
      weather: clearWeather,
    });

    expect(workdayRes.stops[0].spot.venueType).toBe('office_hub');
    expect(holidayRes.stops[0].spot.venueType).not.toBe('office_hub');
    expect(holidayRes.hourlyTidal[9].morningSpot).not.toBe(workdayRes.hourlyTidal[9].morningSpot);
    expect(holidayRes.dayType).toBe('holiday');
  });

  it('applies custom AI business profile weights, unit, and strategy advice', () => {
    const customProfile: BusinessProfile = {
      ...BUSINESS_PROFILES.coffee_truck,
      id: 'custom',
      label: '手工现烤贝果车',
      shortLabel: '贝果车',
      stockUnit: '个',
      competitorKeyword: '贝果|烘焙|面包',
      aiStrategyAdvice: '早间锚定写字楼早餐刚需，午后切向文艺街区卖礼盒装。',
      defaultRoi: {
        avgTicket: 32,
        grossMargin: 0.68,
        maxDailyStock: 180,
        fixedDailyCost: 520,
        costPerKm: 4.5,
      },
    };

    const res = buildDailySchedule({
      candidates: shanghai.spots,
      businessType: 'custom',
      customProfile,
      weather: clearWeather,
    });

    expect(res.activeProfile.label).toBe('手工现烤贝果车');
    expect(res.activeProfile.stockUnit).toBe('个');
    expect(res.kpis.totalStock).toBeLessThanOrEqual(180);
    expect(res.evidence.businessLayer[0]).toContain('手工现烤贝果车');
  });
});
