import { getVenueTidalTemplate, PRESET_CITIES } from '@/data/presets';
import { cacheGet, cacheSet, makeTelemetryId } from '@/lib/amap/cache';
import { estimateDriveMinutes, haversineKm, RouteEdge } from '@/lib/engine/scheduler';
import {
  ApiTelemetryItem,
  BusinessProfile,
  CandidateSpot,
  CompetitorPoint,
  VenueType,
  WeatherMode,
  WeatherSnapshot,
} from '@/types/popup';

const AMAP_REST_BASE = 'https://restapi.amap.com';
const FETCH_TIMEOUT_MS = 6500;

export function getWebServiceKey(): string {
  return (process.env.AMAP_WEB_SERVICE_KEY || '').trim();
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

export async function getCityWeather(
  city: string,
  mode: WeatherMode,
  adcode?: string
): Promise<{ weather: WeatherSnapshot; telemetry: ApiTelemetryItem }> {
  const preset = PRESET_CITIES[city];
  const started = Date.now();

  if (mode === 'clear') {
    return {
      weather: {
        city,
        condition: '晴朗少云',
        temperature: preset?.defaultWeather.temperature ?? 21,
        humidity: 50,
        windPower: '2级',
        isRainy: false,
        mode,
        source: 'preset',
      },
      telemetry: {
        id: makeTelemetryId('weather'),
        service: 'weather',
        label: '天气状态（手动模拟晴天）',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `${city} · 晴朗少云`,
        timestamp: nowIso(),
      },
    };
  }

  if (mode === 'rain_storm') {
    return {
      weather: {
        city,
        condition: '模拟中到大雨',
        temperature: (preset?.defaultWeather.temperature ?? 18) - 4,
        humidity: 92,
        windPower: '5级阵风',
        isRainy: true,
        mode,
        source: 'preset',
      },
      telemetry: {
        id: makeTelemetryId('weather'),
        service: 'weather',
        label: '天气应急（模拟暴雨 Plan B）',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `${city} · 已激活室内避雨替换`,
        timestamp: nowIso(),
      },
    };
  }

  const key = getWebServiceKey();
  const queryCity = adcode || city;
  const cacheKey = `amap:weather:${queryCity}`;
  const cached = cacheGet<WeatherSnapshot>(cacheKey);
  if (cached) {
    return {
      weather: { ...cached, source: 'cached', mode },
      telemetry: {
        id: makeTelemetryId('weather'),
        service: 'weather',
        label: '高德实时天气 API',
        status: 'cached',
        latencyMs: Date.now() - started,
        detail: `缓存命中 · ${cached.condition} ${cached.temperature}℃`,
        timestamp: nowIso(),
      },
    };
  }

  if (!key) {
    const def = preset?.defaultWeather ?? {
      condition: '多云',
      temperature: 18,
      humidity: 55,
      windPower: '3级',
      isRainy: false,
    };
    return {
      weather: { city, ...def, mode, source: 'preset' },
      telemetry: {
        id: makeTelemetryId('weather'),
        service: 'weather',
        label: '高德实时天气 API',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: '未配置 AMAP_WEB_SERVICE_KEY，使用默认气候画像',
        timestamp: nowIso(),
      },
    };
  }

  try {
    const url = `${AMAP_REST_BASE}/v3/weather/weatherInfo?key=${encodeURIComponent(key)}&city=${encodeURIComponent(queryCity)}&extensions=base`;
    const data = await fetchJsonWithTimeout<{
      status: string;
      info: string;
      lives?: Array<{
        city: string;
        weather: string;
        temperature: string;
        humidity: string;
        windpower: string;
        reporttime: string;
      }>;
    }>(url);

    const live = data.lives?.[0];
    if (data.status === '1' && live) {
      const isRainy = /雨|雪|雷|雹|沙/.test(live.weather);
      const snapshot: WeatherSnapshot = {
        city: live.city || city,
        condition: live.weather,
        temperature: Number(live.temperature) || 18,
        humidity: Number(live.humidity) || undefined,
        windPower: live.windpower ? `${live.windpower}级` : undefined,
        isRainy,
        mode,
        source: 'live',
        reportTime: live.reporttime,
      };
      cacheSet(cacheKey, snapshot, 15 * 60 * 1000);
      return {
        weather: snapshot,
        telemetry: {
          id: makeTelemetryId('weather'),
          service: 'weather',
          label: '高德实时天气 API',
          status: 'live',
          latencyMs: Date.now() - started,
          detail: `${live.city} · ${live.weather} ${live.temperature}℃`,
          timestamp: nowIso(),
        },
      };
    }
    throw new Error(data.info || 'empty weather');
  } catch (err) {
    const def = preset?.defaultWeather ?? {
      condition: '多云',
      temperature: 18,
      humidity: 55,
      windPower: '3级',
      isRainy: false,
    };
    return {
      weather: { city, ...def, mode, source: 'preset' },
      telemetry: {
        id: makeTelemetryId('weather'),
        service: 'weather',
        label: '高德实时天气 API',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `实时查询降级: ${(err as Error).message}`,
        timestamp: nowIso(),
      },
    };
  }
}

export async function geocodeCityCenter(
  city: string
): Promise<{ center: [number, number]; adcode: string; normalizedCity: string; telemetry?: ApiTelemetryItem }> {
  const preset = PRESET_CITIES[city];
  if (preset) {
    return { center: preset.center, adcode: preset.adcode, normalizedCity: preset.city };
  }
  const key = getWebServiceKey();
  if (!key) {
    return {
      center: [116.3974, 39.9093],
      adcode: '110000',
      normalizedCity: city,
      telemetry: {
        id: makeTelemetryId('geo'),
        service: 'geocode',
        label: '高德地理编码 API',
        status: 'fallback',
        latencyMs: 0,
        detail: '未配置 Web 服务 Key，使用默认坐标',
        timestamp: nowIso(),
      },
    };
  }
  const started = Date.now();
  const cacheKey = `amap:geo:${city}`;
  const cached = cacheGet<{ center: [number, number]; adcode: string; normalizedCity: string }>(cacheKey);
  if (cached) {
    return {
      ...cached,
      telemetry: {
        id: makeTelemetryId('geo'),
        service: 'geocode',
        label: '高德地理编码 API',
        status: 'cached',
        latencyMs: Date.now() - started,
        detail: `缓存命中 · ${cached.normalizedCity}`,
        timestamp: nowIso(),
      },
    };
  }
  try {
    const url = `${AMAP_REST_BASE}/v3/geocode/geo?key=${encodeURIComponent(key)}&address=${encodeURIComponent(city)}`;
    const data = await fetchJsonWithTimeout<{
      status: string;
      geocodes?: Array<{ location: string; adcode: string; city?: string | string[]; province?: string }>;
    }>(url);
    const first = data.geocodes?.[0];
    if (data.status === '1' && first?.location) {
      const [lng, lat] = first.location.split(',').map(Number);
      const normCity = Array.isArray(first.city) ? first.province || city : first.city || first.province || city;
      const result = { center: [lng, lat] as [number, number], adcode: first.adcode || '', normalizedCity: normCity };
      cacheSet(cacheKey, result);
      return {
        ...result,
        telemetry: {
          id: makeTelemetryId('geo'),
          service: 'geocode',
          label: '高德地理编码 API',
          status: 'live',
          latencyMs: Date.now() - started,
          detail: `${normCity} [${lng.toFixed(3)}, ${lat.toFixed(3)}]`,
          timestamp: nowIso(),
        },
      };
    }
    throw new Error('no geocode found');
  } catch (err) {
    return {
      center: [120.1551, 30.2741],
      adcode: '330100',
      normalizedCity: city,
      telemetry: {
        id: makeTelemetryId('geo'),
        service: 'geocode',
        label: '高德地理编码 API',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `地理编码降级: ${(err as Error).message}`,
        timestamp: nowIso(),
      },
    };
  }
}

interface AmapPoiRaw {
  id: string;
  name: string;
  location: string;
  adname?: string;
  address?: string | string[];
  distance?: string;
  type?: string;
}

export async function discoverCityCandidates(
  city: string,
  profile: BusinessProfile
): Promise<{ spots: CandidateSpot[]; telemetry: ApiTelemetryItem }> {
  const started = Date.now();
  const key = getWebServiceKey();
  const cacheKey = `amap:discover:${city}:${profile.id}`;
  const cached = cacheGet<CandidateSpot[]>(cacheKey);
  if (cached) {
    return {
      spots: cached,
      telemetry: {
        id: makeTelemetryId('poi'),
        service: 'poi_search',
        label: '高德全国 POI 载体发现',
        status: 'cached',
        latencyMs: Date.now() - started,
        detail: `缓存命中 · ${cached.length} 个 ${city} 候选载体`,
        timestamp: nowIso(),
      },
    };
  }

  if (!key) {
    // 无 Key 时基于上海模板生成可演示候选点提示
    const fallbackCenter: [number, number] = [120.1551, 30.2741];
    const generated: CandidateSpot[] = [
      { name: `${city}核心商务广场`, venueType: 'office_hub' as VenueType, indoorCapable: false, dLng: 0.015, dLat: 0.01 },
      { name: `${city}地铁商圈广场`, venueType: 'metro_plaza' as VenueType, indoorCapable: false, dLng: -0.008, dLat: 0.006 },
      { name: `${city}滨水公园草坪`, venueType: 'park_waterfront' as VenueType, indoorCapable: false, dLng: -0.022, dLat: -0.011 },
      { name: `${city}文创艺术街区`, venueType: 'creative_park' as VenueType, indoorCapable: false, dLng: 0.019, dLat: -0.015 },
      { name: `${city}特色夜市街`, venueType: 'night_market' as VenueType, indoorCapable: false, dLng: 0.006, dLat: -0.021 },
      { name: `${city}中心购物中心中庭`, venueType: 'mall_atrium' as VenueType, indoorCapable: true, dLng: -0.002, dLat: 0.012 },
      { name: `${city}城东商业综合体中庭`, venueType: 'mall_atrium' as VenueType, indoorCapable: true, dLng: 0.026, dLat: 0.004 },
      { name: `${city}天街室内连廊`, venueType: 'mall_atrium' as VenueType, indoorCapable: true, dLng: -0.018, dLat: 0.019 },
    ].map((item, idx) => ({
      id: `dyn-${city}-${idx}`,
      city,
      name: item.name,
      district: '主城区',
      address: `${city}核心示范区（配置高德 Key 后自动检索真实 POI）`,
      lng: Number((fallbackCenter[0] + item.dLng).toFixed(4)),
      lat: Number((fallbackCenter[1] + item.dLat).toFixed(4)),
      venueType: item.venueType,
      indoorCapable: item.indoorCapable,
      tags: item.indoorCapable ? ['避雨 Plan B', '室内中庭'] : ['示范锚点'],
      audienceLabel: item.venueType === 'office_hub' ? '办公白领' : item.venueType === 'night_market' ? '夜经济客群' : '城市休闲客群',
      parkingNote: '配置高德 Web 服务 Key 后可获取真实地标地址',
      complianceNote: '属合法商圈/公共文化载体类型',
      baseTraffic: 3200 + (idx % 4) * 350,
      tidalProfile: getVenueTidalTemplate(item.venueType),
      competitorCount: 3 + (idx % 5),
      competitorSource: 'preset',
      estimatedFootprintM: 480,
    }));

    return {
      spots: generated,
      telemetry: {
        id: makeTelemetryId('poi'),
        service: 'poi_search',
        label: '高德全国 POI 载体发现',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: '未配置 AMAP_WEB_SERVICE_KEY，使用占位城市锚点',
        timestamp: nowIso(),
      },
    };
  }

  const queries: Array<{ keyword: string; venueType: VenueType; indoorCapable: boolean; audienceLabel: string; tags: string[] }> = [
    { keyword: '软件园|写字楼广场|CBD', venueType: 'office_hub', indoorCapable: false, audienceLabel: '办公白领 / 商务客群', tags: ['早高峰强', '刚需高频'] },
    { keyword: '公园|滨江|湿地公园', venueType: 'park_waterfront', indoorCapable: false, audienceLabel: '露营青年 / 家庭客群', tags: ['午后休闲', '高颜值出片'] },
    { keyword: '创意园|步行街|文创', venueType: 'creative_park', indoorCapable: false, audienceLabel: '潮流青年 / 文艺游客', tags: ['社交打卡', '午晚双峰'] },
    { keyword: '夜市|美食街|小吃街', venueType: 'night_market', indoorCapable: false, audienceLabel: '夜生活青年 / 游客', tags: ['夜间爆发', '烟火气'] },
    { keyword: '购物中心|万达广场|大悦城', venueType: 'mall_atrium', indoorCapable: true, audienceLabel: '全天候购物客 / 家庭', tags: ['避雨 Plan B', '室内恒温'] },
  ];

  try {
    const results = await Promise.all(
      queries.map(async (q) => {
        const url = `${AMAP_REST_BASE}/v3/place/text?key=${encodeURIComponent(key)}&keywords=${encodeURIComponent(q.keyword)}&city=${encodeURIComponent(city)}&citylimit=true&offset=3&page=1`;
        const data = await fetchJsonWithTimeout<{ status: string; pois?: AmapPoiRaw[] }>(url);
        return { q, pois: data.status === '1' && data.pois ? data.pois : [] };
      })
    );

    const seenNames = new Set<string>();
    const spots: CandidateSpot[] = [];

    for (const { q, pois } of results) {
      for (const poi of pois) {
        if (!poi.location || seenNames.has(poi.name)) continue;
        seenNames.add(poi.name);
        const [lng, lat] = poi.location.split(',').map(Number);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        spots.push({
          id: `amap-${poi.id}`,
          city,
          name: poi.name,
          district: poi.adname || '主城区',
          address: Array.isArray(poi.address) ? poi.address[0] || poi.name : poi.address || poi.name,
          lng,
          lat,
          venueType: q.venueType,
          indoorCapable: q.indoorCapable,
          tags: q.tags,
          audienceLabel: q.audienceLabel,
          parkingNote: q.indoorCapable ? '商业综合体配有地下货运通道与装卸区' : '建议提前确认临停与外摆电力接口',
          complianceNote: '检索自高德真实商业/公共空间载体',
          baseTraffic: q.venueType === 'night_market' ? 4200 : q.venueType === 'mall_atrium' ? 3900 : 3500,
          tidalProfile: getVenueTidalTemplate(q.venueType),
          competitorCount: 4,
          competitorSource: 'preset',
          estimatedFootprintM: 500,
        });
      }
    }

    if (spots.length >= 3) {
      cacheSet(cacheKey, spots);
      return {
        spots,
        telemetry: {
          id: makeTelemetryId('poi'),
          service: 'poi_search',
          label: '高德全国 POI 载体发现',
          status: 'live',
          latencyMs: Date.now() - started,
          detail: `在「${city}」实时检索到 ${spots.length} 个合法商业载体`,
          timestamp: nowIso(),
        },
      };
    }
    throw new Error('insufficient live POIs');
  } catch (err) {
    return {
      spots: PRESET_CITIES['上海'].spots.slice(0, 6).map((s, i) => ({
        ...s,
        id: `fb-${city}-${i}`,
        city,
        name: `${city} · ${s.name.replace(/上海|陆家嘴|静安寺|徐汇滨江/, '示范点')}`,
      })),
      telemetry: {
        id: makeTelemetryId('poi'),
        service: 'poi_search',
        label: '高德全国 POI 载体发现',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `POI 实时检索降级: ${(err as Error).message}`,
        timestamp: nowIso(),
      },
    };
  }
}

export async function enrichCompetitorsForSpots(
  spots: CandidateSpot[],
  keyword: string
): Promise<{ spots: CandidateSpot[]; telemetry: ApiTelemetryItem }> {
  const started = Date.now();
  const key = getWebServiceKey();
  if (!key) {
    return {
      spots,
      telemetry: {
        id: makeTelemetryId('comp'),
        service: 'competitor',
        label: '高德周边 500m 竞品扫描',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: '未配置 AMAP_WEB_SERVICE_KEY，沿用基线竞品密度',
        timestamp: nowIso(),
      },
    };
  }

  let liveHits = 0;
  let cacheHits = 0;

  // 并发限流：最多扫描前 9 个候选点，避免触发 QPS 限流
  const targetSpots = spots.slice(0, 9);
  const enrichedMap = new Map<string, { count: number; list: CompetitorPoint[]; source: 'live' | 'cached' }>();

  await Promise.all(
    targetSpots.map(async (spot) => {
      const cacheKey = `amap:comp:${spot.lng.toFixed(4)},${spot.lat.toFixed(4)}:${keyword}`;
      const cached = cacheGet<{ count: number; list: CompetitorPoint[] }>(cacheKey);
      if (cached) {
        cacheHits++;
        enrichedMap.set(spot.id, { ...cached, source: 'cached' });
        return;
      }
      try {
        const url = `${AMAP_REST_BASE}/v3/place/around?key=${encodeURIComponent(key)}&location=${spot.lng},${latSafe(spot.lat)}&keywords=${encodeURIComponent(keyword)}&radius=500&offset=20&page=1`;
        const data = await fetchJsonWithTimeout<{ status: string; count?: string; pois?: AmapPoiRaw[] }>(url);
        if (data.status === '1') {
          const count = Number(data.count ?? data.pois?.length ?? 0);
          const list: CompetitorPoint[] = (data.pois ?? []).slice(0, 8).map((p) => {
            const [plng, plat] = (p.location || '').split(',').map(Number);
            return {
              name: p.name,
              lng: plng,
              lat: plat,
              distanceM: p.distance ? Number(p.distance) : undefined,
              type: p.type,
            };
          });
          cacheSet(cacheKey, { count, list });
          enrichedMap.set(spot.id, { count, list, source: 'live' });
          liveHits++;
        }
      } catch {
        // 保留原 preset 数据
      }
    })
  );

  const enriched = spots.map((spot) => {
    const info = enrichedMap.get(spot.id);
    if (!info) return spot;
    return {
      ...spot,
      competitorCount: Math.min(25, info.count),
      competitors: info.list.length > 0 ? info.list : spot.competitors,
      competitorSource: info.source,
    };
  });

  const status = liveHits > 0 ? 'live' : cacheHits > 0 ? 'cached' : 'fallback';
  return {
    spots: enriched,
    telemetry: {
      id: makeTelemetryId('comp'),
      service: 'competitor',
      label: '高德周边 500m 竞品扫描',
      status,
      latencyMs: Date.now() - started,
      detail: `实时 ${liveHits} 点 / 缓存 ${cacheHits} 点（关键词: ${keyword}）`,
      timestamp: nowIso(),
    },
  };
}

function latSafe(lat: number): string {
  return Number.isFinite(lat) ? lat.toFixed(6) : '0';
}

export async function getDrivingRouteEdge(
  from: CandidateSpot,
  to: CandidateSpot
): Promise<{ edge: RouteEdge; telemetry: ApiTelemetryItem }> {
  const started = Date.now();
  const key = getWebServiceKey();
  const cacheKey = `amap:drive:${from.id}:${to.id}`;
  const cached = cacheGet<RouteEdge>(cacheKey);
  if (cached) {
    return {
      edge: { ...cached, source: 'cached' },
      telemetry: {
        id: makeTelemetryId('drive'),
        service: 'driving_route',
        label: `高德驾车路径（${from.name.slice(0, 6)}→${to.name.slice(0, 6)}）`,
        status: 'cached',
        latencyMs: Date.now() - started,
        detail: `${cached.distanceKm} km · ${cached.durationMin} 分钟`,
        timestamp: nowIso(),
      },
    };
  }

  if (!key) {
    const km = haversineKm([from.lng, from.lat], [to.lng, to.lat]);
    const min = estimateDriveMinutes(km);
    return {
      edge: {
        distanceKm: km,
        durationMin: min,
        polyline: [
          [from.lng, from.lat],
          [to.lng, to.lat],
        ],
        source: 'estimated',
      },
      telemetry: {
        id: makeTelemetryId('drive'),
        service: 'driving_route',
        label: `驾车转场估算（${from.name.slice(0, 6)}→${to.name.slice(0, 6)}）`,
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `${km} km · 约 ${min} 分钟（未配 Key 估算）`,
        timestamp: nowIso(),
      },
    };
  }

  try {
    const url = `${AMAP_REST_BASE}/v3/direction/driving?key=${encodeURIComponent(key)}&origin=${from.lng},${from.lat}&destination=${to.lng},${to.lat}&strategy=0`;
    const data = await fetchJsonWithTimeout<{
      status: string;
      route?: {
        paths?: Array<{
          distance: string;
          duration: string;
          steps?: Array<{ polyline?: string }>;
        }>;
      };
    }>(url);

    const path = data.route?.paths?.[0];
    if (data.status === '1' && path) {
      const distanceKm = Math.round((Number(path.distance) / 1000) * 10) / 10;
      const durationMin = Math.max(3, Math.round(Number(path.duration) / 60));
      const polyline: [number, number][] = [];
      for (const step of path.steps ?? []) {
        if (!step.polyline) continue;
        for (const pair of step.polyline.split(';')) {
          const [lng, lat] = pair.split(',').map(Number);
          if (Number.isFinite(lng) && Number.isFinite(lat)) {
            polyline.push([lng, lat]);
          }
        }
      }
      const edge: RouteEdge = {
        distanceKm,
        durationMin,
        polyline: polyline.length >= 2 ? polyline : [[from.lng, from.lat], [to.lng, to.lat]],
        source: 'live',
      };
      cacheSet(cacheKey, edge);
      return {
        edge,
        telemetry: {
          id: makeTelemetryId('drive'),
          service: 'driving_route',
          label: `高德驾车路径（${from.name.slice(0, 6)}→${to.name.slice(0, 6)}）`,
          status: 'live',
          latencyMs: Date.now() - started,
          detail: `${distanceKm} km · ${durationMin} 分钟（真实路网 ${edge.polyline.length} 点）`,
          timestamp: nowIso(),
        },
      };
    }
    throw new Error('empty route');
  } catch (err) {
    const km = haversineKm([from.lng, from.lat], [to.lng, to.lat]);
    const min = estimateDriveMinutes(km);
    return {
      edge: {
        distanceKm: km,
        durationMin: min,
        polyline: [
          [from.lng, from.lat],
          [to.lng, to.lat],
        ],
        source: 'estimated',
      },
      telemetry: {
        id: makeTelemetryId('drive'),
        service: 'driving_route',
        label: `驾车转场估算（${from.name.slice(0, 6)}→${to.name.slice(0, 6)}）`,
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `路网查询降级: ${(err as Error).message}`,
        timestamp: nowIso(),
      },
    };
  }
}
