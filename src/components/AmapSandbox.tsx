'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  Play,
  Pause,
  Navigation,
  FileDown,
  Eye,
  EyeOff,
  Box,
  Square,
  TrendingUp,
  Users,
  Route,
  ShieldAlert,
  Sparkles,
  TrafficCone,
  SlidersHorizontal,
  Compass,
} from 'lucide-react';
import { TIME_SLOTS } from '@/data/presets';
import { getAdjustedHourlyTidal } from '@/lib/engine/scheduler';
import {
  CandidateSpot,
  HealthStatus,
  QianyuInsightResult,
  RouteStrategy,
  ScheduleResponse,
  TimeSlotId,
  TmcStatus,
} from '@/types/popup';

interface AmapSandboxProps {
  schedule: ScheduleResponse | null;
  health?: HealthStatus;
  selectedHour: number;
  isPlaying: boolean;
  showCompetitors: boolean;
  showTraffic: boolean;
  viewMode: '2D' | '3D';
  routeStrategy: RouteStrategy;
  activeSlotId: TimeSlotId | null;
  insightsBySpotId: Record<string, QianyuInsightResult>;
  flyTarget: { lng: number; lat: number; zoom?: number; seq: number } | null;
  onChangeHour: (h: number) => void;
  onTogglePlay: () => void;
  onToggleCompetitors: () => void;
  onToggleTraffic: () => void;
  onChangeViewMode: (m: '2D' | '3D') => void;
  onChangeRouteStrategy: (s: RouteStrategy) => void;
  onSelectSlot: (slotId: TimeSlotId) => void;
  onOpenPersonalMap: () => void;
  onExportMarkdown: () => void;
  onOpenConfigHelp: () => void;
}

declare global {
  interface Window {
    _AMapSecurityConfig?: { serviceHost?: string; securityJsCode?: string };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    AMap?: any;
  }
}

const ROUTE_STRATEGIES: Array<{ id: RouteStrategy; label: string; desc: string }> = [
  { id: '32', label: '躲避拥堵', desc: '高德综合最优推荐' },
  { id: '38', label: '速度最快', desc: '优先高架与主干道' },
  { id: '33', label: '少红绿灯', desc: '减少启停损耗' },
  { id: '34', label: '距离最短', desc: '压低空驶里程油电费' },
];

const TMC_COLORS: Record<TmcStatus, string> = {
  畅通: '#10B981',
  缓行: '#F59E0B',
  拥堵: '#F97316',
  严重拥堵: '#F43F5E',
  未知: '#06B6D4',
};

function loadAmapScript(jsKey: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.AMap) {
      resolve();
      return;
    }
    const existing = document.getElementById('amap-js-sdk');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('AMap load error')));
      return;
    }
    window._AMapSecurityConfig = {
      serviceHost: `${window.location.origin}/_AMapService`,
    };
    const script = document.createElement('script');
    script.id = 'amap-js-sdk';
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(jsKey)}&plugin=AMap.Scale`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('无法加载高德 JS API 2.0'));
    document.head.appendChild(script);
  });
}

function computeSvgProjection(spots: CandidateSpot[], center: [number, number]) {
  const lngs = spots.length > 0 ? spots.map((s) => s.lng) : [center[0] - 0.05, center[0] + 0.05];
  const lats = spots.length > 0 ? spots.map((s) => s.lat) : [center[1] - 0.05, center[1] + 0.05];
  const minLng = Math.min(...lngs) - 0.018;
  const maxLng = Math.max(...lngs) + 0.018;
  const minLat = Math.min(...lats) - 0.015;
  const maxLat = Math.max(...lats) + 0.015;
  const spanLng = Math.max(0.02, maxLng - minLng);
  const spanLat = Math.max(0.02, maxLat - minLat);

  return (lng: number, lat: number): { x: number; y: number } => ({
    x: 8 + ((lng - minLng) / spanLng) * 84,
    y: 12 + (1 - (lat - minLat) / spanLat) * 64,
  });
}

export function AmapSandbox({
  schedule,
  health,
  selectedHour,
  isPlaying,
  showCompetitors,
  showTraffic,
  viewMode,
  routeStrategy,
  activeSlotId,
  insightsBySpotId,
  flyTarget,
  onChangeHour,
  onTogglePlay,
  onToggleCompetitors,
  onToggleTraffic,
  onChangeViewMode,
  onChangeRouteStrategy,
  onSelectSlot,
  onOpenPersonalMap,
  onExportMarkdown,
  onOpenConfigHelp,
}: AmapSandboxProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const trafficLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const overlaysRef = useRef<any[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  const jsKey = (process.env.NEXT_PUBLIC_AMAP_JS_KEY || '').trim();
  const shouldUseAmap = Boolean(jsKey && (health?.amapJsKey ?? true));

  // 初始化高德 3D 地图 + 实时路况图层
  useEffect(() => {
    if (!shouldUseAmap || !mapContainerRef.current) return;
    let cancelled = false;

    loadAmapScript(jsKey)
      .then(() => {
        if (cancelled || !mapContainerRef.current || !window.AMap) return;
        const center = schedule?.center ?? [121.4737, 31.2304];
        const map = new window.AMap.Map(mapContainerRef.current, {
          viewMode,
          pitch: viewMode === '3D' ? 48 : 0,
          zoom: 12.2,
          center,
          mapStyle: 'amap://styles/darkblue',
          showBuildingBlock: true,
        });
        if (window.AMap.Scale) {
          map.addControl(new window.AMap.Scale());
        }
        if (window.AMap.TileLayer?.Traffic) {
          const trafficLayer = new window.AMap.TileLayer.Traffic({
            autoRefresh: true,
            interval: 180,
            opacity: 0.72,
          });
          if (showTraffic) map.add(trafficLayer);
          trafficLayerRef.current = trafficLayer;
        }
        mapRef.current = map;
        setMapReady(true);
        setMapLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setMapLoadError((err as Error).message);
        }
      });

    return () => {
      cancelled = true;
      trafficLayerRef.current = null;
      if (mapRef.current) {
        mapRef.current.destroy();
        mapRef.current = null;
      }
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldUseAmap, jsKey]);

  // 实时路况图层显隐
  useEffect(() => {
    const map = mapRef.current;
    const layer = trafficLayerRef.current;
    if (!map || !layer) return;
    try {
      if (showTraffic) {
        map.add(layer);
      } else {
        map.remove(layer);
      }
    } catch {
      // ignore duplicate add/remove
    }
  }, [showTraffic, mapReady]);

  // 切换 2D/3D 视角
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.setPitch(viewMode === '3D' ? 48 : 0, false, 600);
    } catch {
      // ignore
    }
  }, [viewMode]);

  // 飞跃到指定点位
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTarget) return;
    try {
      map.setZoomAndCenter(flyTarget.zoom ?? 14.5, [flyTarget.lng, flyTarget.lat], false, 650);
    } catch {
      // ignore
    }
  }, [flyTarget]);

  // 重绘覆盖物：千舆15分钟步行等时圈 + 动态潮汐光晕 + TMC路况着色驾车线 + 竞品红点 + 主推荐气泡
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !window.AMap || !schedule) return;

    if (overlaysRef.current.length > 0) {
      map.remove(overlaysRef.current);
      overlaysRef.current = [];
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const added: any[] = [];
    const AMap = window.AMap;

    // 1. 千舆 15 分钟真实步行等时圈多边形
    for (const stop of schedule.stops) {
      const poly = insightsBySpotId[stop.spot.id]?.isochronePolygon;
      if (poly && poly.length >= 3) {
        const polygon = new AMap.Polygon({
          path: poly,
          fillColor: '#14B8A6',
          fillOpacity: 0.16,
          strokeColor: '#2DD4BF',
          strokeWeight: 2,
          strokeStyle: 'dashed',
          strokeOpacity: 0.85,
          zIndex: 60,
        });
        added.push(polygon);
      }
    }

    // 2. 全城候选点动态潮汐光晕圈（实时按工作日/节假日系数缩放）
    for (const spot of schedule.allCandidates) {
      const tidalVal = getAdjustedHourlyTidal(spot, selectedHour, schedule.dayType);
      const isSelected = schedule.stops.some((s) => s.spot.id === spot.id);
      const radius = Math.round(180 + tidalVal * (isSelected ? 7.2 : 3.8));
      const fillColor = spot.indoorCapable
        ? '#10B981'
        : tidalVal >= 80
          ? '#F59E0B'
          : tidalVal >= 55
            ? '#06B6D4'
            : '#475569';
      const circle = new AMap.Circle({
        center: [spot.lng, spot.lat],
        radius,
        fillColor,
        fillOpacity: isSelected ? 0.22 : 0.1,
        strokeColor: fillColor,
        strokeOpacity: isSelected ? 0.65 : 0.2,
        strokeWeight: isSelected ? 2 : 1,
        bubble: true,
      });
      added.push(circle);
    }

    // 3. 早→午→晚真实驾车路线（若有 v5 TMC 分段则按拥堵状态着色）
    schedule.stops.forEach((st, idx) => {
      if (idx === 0) return;
      if (st.tmcSegments && st.tmcSegments.length > 0 && showTraffic) {
        for (const seg of st.tmcSegments) {
          if (seg.polyline.length < 2) continue;
          added.push(
            new AMap.Polyline({
              path: seg.polyline,
              strokeColor: TMC_COLORS[seg.status] || st.color,
              strokeWeight: 6,
              strokeOpacity: 0.92,
              lineJoin: 'round',
              showDir: true,
              zIndex: 95,
            })
          );
        }
      } else if (st.transferPolyline.length >= 2) {
        added.push(
          new AMap.Polyline({
            path: st.transferPolyline,
            strokeColor: st.color,
            strokeWeight: 5,
            strokeOpacity: 0.92,
            lineJoin: 'round',
            showDir: true,
            strokeStyle: st.routeSource === 'estimated' ? 'dashed' : 'solid',
            zIndex: 90,
          })
        );
      }
    });

    // 4. 竞品红点图层
    if (showCompetitors) {
      for (const spot of schedule.allCandidates) {
        for (const comp of spot.competitors ?? []) {
          if (!Number.isFinite(comp.lng) || !Number.isFinite(comp.lat)) continue;
          added.push(
            new AMap.CircleMarker({
              center: [comp.lng, comp.lat],
              radius: 4.5,
              fillColor: '#F43F5E',
              fillOpacity: 0.85,
              strokeColor: '#FFF1F2',
              strokeWeight: 1,
            })
          );
        }
      }
    }

    // 5. 主推荐点位气泡 Marker
    schedule.stops.forEach((st, idx) => {
      const isFocused = activeSlotId === st.slotId;
      const badgeText = st.spot.indoorCapable ? '🛡 避雨' : `${idx + 1}`;
      const content = document.createElement('div');
      content.className = 'cursor-pointer select-none';
      content.innerHTML = `
        <div style="
          display:flex;align-items:center;gap:6px;
          padding:5px 11px;border-radius:9999px;
          background:rgba(7,11,20,0.92);
          border:2px solid ${st.color};
          box-shadow:0 10px 26px rgba(0,0,0,0.5)${isFocused ? `, 0 0 20px ${st.color}AA` : ''};
          transform:${isFocused ? 'scale(1.08)' : 'scale(1)'};
          transition:transform .2s;
          white-space:nowrap;
        ">
          <span style="
            font-size:11px;font-weight:800;padding:1px 6px;border-radius:9999px;
            background:${st.color};color:#070B14;
          ">${badgeText}</span>
          <span style="font-size:12px;font-weight:600;color:#F8FAFC;">${st.spot.name}</span>
          <span style="font-size:11px;font-weight:700;color:#34D399;">¥${st.financials.netProfit}</span>
        </div>
      `;
      const marker = new AMap.Marker({
        position: [st.spot.lng, st.spot.lat],
        content,
        anchor: 'bottom-center',
        zIndex: isFocused ? 220 : 120 + idx,
      });
      marker.on('click', () => onSelectSlot(st.slotId));
      added.push(marker);
    });

    map.add(added);
    overlaysRef.current = added;

    if (!flyTarget) {
      map.setFitView(
        added.filter((item) => item instanceof AMap.Marker),
        false,
        [95, 95, 195, 95]
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, mapReady, selectedHour, showCompetitors, showTraffic, activeSlotId, insightsBySpotId]);

  const project = useMemo(() => {
    if (!schedule) return null;
    return computeSvgProjection(schedule.allCandidates, schedule.center);
  }, [schedule]);

  const useFallbackCanvas = !shouldUseAmap || Boolean(mapLoadError);

  return (
    <section className="relative flex-1 min-w-0 h-full overflow-hidden bg-[#060A14]">
      {!useFallbackCanvas && <div ref={mapContainerRef} className="w-full h-full" />}

      {/* 降级战术投影底图 */}
      {useFallbackCanvas && schedule && project && (
        <div className="relative w-full h-full overflow-hidden select-none">
          <div
            className="absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                'radial-gradient(circle at 28% 35%, rgba(6,182,212,0.22), transparent 46%), radial-gradient(circle at 72% 58%, rgba(168,85,247,0.2), transparent 44%), linear-gradient(rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.08) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 100% 100%, 42px 42px, 42px 42px',
              transform: viewMode === '3D' ? 'perspective(1100px) rotateX(18deg) scale(1.06)' : 'none',
              transformOrigin: 'center 58%',
              transition: 'transform 0.5s ease',
            }}
          />

          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
            {/* 千舆 15 分钟等时圈 SVG 兜底绘制 */}
            {schedule.stops.map((st) => {
              const poly = insightsBySpotId[st.spot.id]?.isochronePolygon;
              if (!poly || poly.length < 3) return null;
              const d = poly
                .map(([lng, lat], i) => {
                  const pt = project(lng, lat);
                  return `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`;
                })
                .join(' ') + ' Z';
              return (
                <path
                  key={`iso-${st.slotId}`}
                  d={d}
                  fill="rgba(20,184,166,0.18)"
                  stroke="#2DD4BF"
                  strokeWidth="0.4"
                  strokeDasharray="1.2 0.8"
                />
              );
            })}

            {schedule.stops.map((st, idx) => {
              if (idx === 0) return null;
              const prev = schedule.stops[idx - 1];
              const p1 = project(prev.spot.lng, prev.spot.lat);
              const p2 = project(st.spot.lng, st.spot.lat);
              const cx = (p1.x + p2.x) / 2;
              const cy = (p1.y + p2.y) / 2 - 5;
              return (
                <path
                  key={`route-${st.slotId}`}
                  d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                  fill="none"
                  stroke={st.color}
                  strokeWidth="0.65"
                  strokeDasharray="1.4 1"
                  opacity="0.92"
                />
              );
            })}
          </svg>

          {schedule.allCandidates.map((spot) => {
            const p = project(spot.lng, spot.lat);
            const tidalVal = getAdjustedHourlyTidal(spot, selectedHour, schedule.dayType);
            const selectedStop = schedule.stops.find((s) => s.spot.id === spot.id);
            const size = Math.round(28 + tidalVal * (selectedStop ? 1.15 : 0.65));
            const glowColor = selectedStop
              ? selectedStop.color
              : spot.indoorCapable
                ? '#10B981'
                : tidalVal >= 75
                  ? '#F59E0B'
                  : '#06B6D4';

            return (
              <div
                key={spot.id}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2"
              >
                <div
                  className={`rounded-full pointer-events-none transition-all duration-500 ${selectedStop ? 'animate-pulse-ring' : ''}`}
                  style={{
                    width: `${size}px`,
                    height: `${size}px`,
                    background: `radial-gradient(circle, ${glowColor}55 0%, ${glowColor}10 60%, transparent 72%)`,
                  }}
                />
                {!selectedStop && (
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-slate-900"
                      style={{ backgroundColor: spot.indoorCapable ? '#10B981' : '#64748B' }}
                    />
                    <span className="mt-0.5 text-[10px] text-slate-400 whitespace-nowrap bg-slate-950/65 px-1 rounded">
                      {spot.name.slice(0, 6)}
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {schedule.stops.map((st, idx) => {
            const p = project(st.spot.lng, st.spot.lat);
            const focused = activeSlotId === st.slotId;
            return (
              <button
                key={`marker-${st.slotId}`}
                type="button"
                onClick={() => onSelectSlot(st.slotId)}
                style={{
                  left: `${p.x}%`,
                  top: `${p.y}%`,
                  borderColor: st.color,
                  boxShadow: focused ? `0 0 24px ${st.color}80` : '0 8px 24px rgba(0,0,0,0.5)',
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-950/90 border-2 text-left transition transform cursor-pointer ${
                  focused ? 'scale-110 z-30' : 'hover:scale-105'
                }`}
              >
                <span
                  className="text-[11px] font-bold px-1.5 py-0.5 rounded-full text-slate-950"
                  style={{ backgroundColor: st.color }}
                >
                  {st.spot.indoorCapable ? '🛡 B' : idx + 1}
                </span>
                <span className="text-xs font-semibold text-white whitespace-nowrap">{st.spot.name}</span>
                <span className="text-[11px] font-bold text-emerald-400">¥{st.financials.netProfit}</span>
              </button>
            );
          })}

          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full glass-panel text-[11px] text-amber-200 border border-amber-500/35">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              {mapLoadError
                ? `高德地图加载失败（${mapLoadError}），已切换战术投影底图`
                : '配置高德 JS Key 后解锁真实 3D 建筑地图与实时路况图层'}
            </span>
            <button
              type="button"
              onClick={onOpenConfigHelp}
              className="underline text-cyan-300 hover:text-cyan-200 cursor-pointer shrink-0"
            >
              配置指引
            </button>
          </div>
        </div>
      )}

      {/* Top-Left Compact KPI Strip */}
      {schedule && (
        <div className="absolute top-3.5 left-3.5 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
          <div className="glass-panel rounded-xl px-3 py-1.5 flex items-center gap-2 pointer-events-auto">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-[10px] text-slate-400 leading-none">全天净利</div>
              <div className="text-sm font-extrabold text-emerald-400 tabular-nums mt-0.5">
                ¥{schedule.kpis.totalNetProfit.toLocaleString()}
              </div>
            </div>
          </div>
          <div className="glass-panel rounded-xl px-3 py-1.5 flex items-center gap-2 pointer-events-auto">
            <Users className="w-4 h-4 text-cyan-400" />
            <div>
              <div className="text-[10px] text-slate-400 leading-none">曝光客流</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                {schedule.kpis.totalExposure.toLocaleString()}
              </div>
            </div>
          </div>
          <div className="glass-panel rounded-xl px-3 py-1.5 flex items-center gap-2 pointer-events-auto">
            <Route className="w-4 h-4 text-amber-400" />
            <div>
              <div className="text-[10px] text-slate-400 leading-none">
                转场 · {schedule.routeQuality.rating}
              </div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                {schedule.kpis.totalTransferKm}km · {schedule.kpis.totalTransferMin}分
              </div>
            </div>
          </div>
          {schedule.weather.isRainy && (
            <div className="rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 bg-rose-500/20 border border-rose-500/45 text-rose-200 text-xs font-semibold pointer-events-auto backdrop-blur">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              <span>室内避雨 {schedule.kpis.indoorStopsCount}/3</span>
            </div>
          )}
        </div>
      )}

      {/* Top-Right Compact Layer Toolbar + Native Popover for Route Strategy */}
      <div className="absolute top-3.5 right-3.5 z-20 flex flex-col items-end gap-1.5">
        <div className="glass-panel rounded-xl p-1 flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onChangeViewMode(viewMode === '3D' ? '2D' : '3D')}
            className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-200 hover:bg-slate-800/80 flex items-center gap-1 cursor-pointer"
            title="切换 2D/3D 视角"
          >
            {viewMode === '3D' ? <Box className="w-3.5 h-3.5 text-cyan-400" /> : <Square className="w-3.5 h-3.5 text-slate-400" />}
            <span>{viewMode}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTraffic}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              showTraffic
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-slate-300 hover:bg-slate-800/80'
            }`}
            title="显隐高德实时路况图层"
          >
            <TrafficCone className="w-3.5 h-3.5" />
            <span>路况</span>
          </button>
          <button
            type="button"
            onClick={onToggleCompetitors}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              showCompetitors
                ? 'bg-rose-500/20 text-rose-300'
                : 'text-slate-300 hover:bg-slate-800/80'
            }`}
            title="显隐 500m 同业竞品红点层"
          >
            {showCompetitors ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>竞品</span>
          </button>
          <button
            type="button"
            popoverTarget="strategy-popover"
            className="px-2 py-1 rounded-lg text-[11px] font-medium text-cyan-300 hover:bg-slate-800/80 flex items-center gap-1 cursor-pointer"
            title="高德驾车 v5 路线策略"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {ROUTE_STRATEGIES.find((s) => s.id === routeStrategy)?.label}
            </span>
          </button>
        </div>

        {/* Native HTML Popover for Route Strategy (top layer, zero z-index hacks) */}
        <div
          id="strategy-popover"
          popover="auto"
          className="glass-panel rounded-xl p-2.5 w-56 shadow-2xl border border-slate-600/60 text-slate-100 m-auto"
        >
          <div className="flex items-center gap-1.5 px-1.5 pb-2 mb-1.5 border-b border-slate-700/60 text-[11px] font-semibold text-cyan-300">
            <Compass className="w-3.5 h-3.5" />
            <span>高德驾车 v5 路线策略</span>
          </div>
          <div className="space-y-1">
            {ROUTE_STRATEGIES.map((st) => {
              const active = routeStrategy === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onChangeRouteStrategy(st.id)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                      : 'hover:bg-slate-800/80 text-slate-200 border border-transparent'
                  }`}
                >
                  <div>
                    <div className="font-semibold">{st.label}</div>
                    <div className="text-[10px] text-slate-400">{st.desc}</div>
                  </div>
                  {active && <span className="text-cyan-300 text-[10px] font-bold">当前</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Unified Floating Bottom Dock (Timeline + Primary CTAs) */}
      <div className="absolute bottom-3 left-3 right-3 z-20">
        <div className="glass-panel rounded-2xl px-3.5 py-2.5 shadow-2xl shadow-black/50 space-y-2">
          {schedule && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? '暂停潮汐动画' : '播放 24 小时潮汐动画'}
                    className="w-7 h-7 rounded-full bg-cyan-400 text-slate-950 flex items-center justify-center hover:bg-cyan-300 cursor-pointer shadow-sm shadow-cyan-400/30"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>
                  <span className="text-xs font-semibold text-white">24h 潮汐轴</span>
                  <span className="text-xs font-extrabold text-cyan-300 tabular-nums">
                    {String(selectedHour).padStart(2, '0')}:00
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  {TIME_SLOTS.map((slot) => {
                    const active = slot.hours.includes(selectedHour);
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => {
                          onChangeHour(slot.defaultHour);
                          onSelectSlot(slot.id);
                        }}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer ${
                          active
                            ? 'text-slate-950 font-bold'
                            : 'text-slate-300 border-slate-700/80 hover:border-slate-500'
                        }`}
                        style={
                          active ? { backgroundColor: slot.color, borderColor: slot.color } : undefined
                        }
                      >
                        {slot.shortLabel} {slot.timeRange.split('–')[0]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-12 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={schedule.hourlyTidal} margin={{ top: 2, right: 4, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="tidalGradV2" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#22D3EE" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#22D3EE" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#64748B', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      interval={3}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(7,11,20,0.95)',
                        border: '1px solid rgba(148,163,184,0.25)',
                        borderRadius: '8px',
                        fontSize: '11px',
                      }}
                      formatter={(value: number) => [`热度 ${value}`, '综合潮汐']}
                    />
                    <ReferenceLine x={`${String(selectedHour).padStart(2, '0')}:00`} stroke="#F59E0B" strokeWidth={2} />
                    <Area
                      type="monotone"
                      dataKey="combined"
                      stroke="#22D3EE"
                      strokeWidth={2}
                      fill="url(#tidalGradV2)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <input
                type="range"
                min={0}
                max={23}
                value={selectedHour}
                onChange={(e) => onChangeHour(Number(e.target.value))}
                aria-label="拖动选择 24 小时潮汐时间"
                className="w-full h-1.5 cursor-pointer block"
              />
            </>
          )}

          {/* Action Buttons inside Unified Dock */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={onOpenPersonalMap}
              disabled={!schedule}
              className="flex-1 min-w-[200px] flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 hover:from-cyan-300 hover:to-blue-400 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold shadow-lg shadow-cyan-500/20 cursor-pointer"
            >
              <Navigation className="w-4 h-4" />
              <span>一键生成高德专属出摊地图（MCP 2.0）</span>
            </button>
            <button
              type="button"
              onClick={onExportMarkdown}
              disabled={!schedule}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-slate-700/70 disabled:opacity-50 text-slate-100 text-xs sm:text-sm font-medium cursor-pointer"
            >
              <FileDown className="w-4 h-4 text-emerald-400" />
              <span>导出执行单</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
