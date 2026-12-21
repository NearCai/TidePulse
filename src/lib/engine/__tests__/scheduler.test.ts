import { describe, expect, it } from 'vitest';
import { BUSINESS_PROFILES, PRESET_CITIES } from '@/data/presets';
import { buildDailySchedule, scoreCandidateForSlot } from '@/lib/engine/scheduler';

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

  it('increases competitionPenalty and lowers totalScore when competitorCount increases', () => {
    const baseSpot = shanghai.spots[0];
    const crowdedSpot = { ...baseSpot, competitorCount: baseSpot.competitorCount + 6 };
    const profile = BUSINESS_PROFILES.coffee_truck;

    const s1 = scoreCandidateForSlot(baseSpot, 'morning', profile, false, 0);
    const s2 = scoreCandidateForSlot(crowdedSpot, 'morning', profile, false, 0);

    expect(s2.competitionPenalty).toBeGreaterThan(s1.competitionPenalty);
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
});
