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
  Layers,
  Eye,
  EyeOff,
  Box,
  Square,
  TrendingUp,
  Users,
  Route,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { TIME_SLOTS } from '@/data/presets';
import {
  CandidateSpot,
  HealthStatus,
  ScheduleResponse,
  TimeSlotId,
} from '@/types/popup';

interface AmapSandboxProps {
  schedule: ScheduleResponse | null;
  health?: HealthStatus;
  selectedHour: number;
  isPlaying: boolean;
  showCompetitors: boolean;
  viewMode: '2D' | '3D';
  activeSlotId: TimeSlotId | null;
  flyTarget: { lng: number; lat: number; zoom?: number; seq: number } | null;
  onChangeHour: (h: number) => void;
  onTogglePlay: () => void;
  onToggleCompetitors: () => void;
  onChangeViewMode: (m: '2D' | '3D') => void;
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
    // 严格通过服务端安全反代注入 securityJsCode，浏览器端不接触明文安全密钥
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
    y: 12 + (1 - (lat - minLat) / spanLat) * 66,
  });
}

export function AmapSandbox({
  schedule,
  health,
  selectedHour,
  isPlaying,
  showCompetitors,
  viewMode,
  activeSlotId,
  flyTarget,
  onChangeHour,
  onTogglePlay,
  onToggleCompetitors,
  onChangeViewMode,
  onSelectSlot,
  onOpenPersonalMap,
  onExportMarkdown,
  onOpenConfigHelp,
}: AmapSandboxProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const overlaysRef = useRef<any[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  const jsKey = (process.env.NEXT_PUBLIC_AMAP_JS_KEY || '').trim();
  const shouldUseAmap = Boolean(jsKey && (health?.amapJsKey ?? true));

  // 初始化高德 3D 地图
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
      if (mapRef.current) {
        mapRef.current.destroy();
        mapRef.current = null;
      }
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldUseAmap, jsKey]);

  // 切换 2D/3D 视角
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.setPitch(viewMode === '3D' ? 48 : 0, false, 600);
    } catch {
      // ignore if unsupported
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

  // 重绘高德覆盖物（潮汐圈 + 驾车转场折线 + 自定义气泡 Marker + 竞品红点）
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

    // 1. 全城候选点潮汐光晕圈（随 selectedHour 实时呼吸缩放）
    for (const spot of schedule.allCandidates) {
      const tidalVal = spot.tidalProfile[selectedHour] ?? 30;
      const isSelected = schedule.stops.some((s) => s.spot.id === spot.id);
      const radius = Math.round(200 + tidalVal * (isSelected ? 7.5 : 4.2));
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
        fillOpacity: isSelected ? 0.24 : 0.11,
        strokeColor: fillColor,
        strokeOpacity: isSelected ? 0.65 : 0.22,
        strokeWeight: isSelected ? 2 : 1,
        bubble: true,
      });
      added.push(circle);
    }

    // 2. 早→午→晚真实驾车路线折线
    schedule.stops.forEach((st, idx) => {
      if (idx === 0 || st.transferPolyline.length < 2) return;
      const polyline = new AMap.Polyline({
        path: st.transferPolyline,
        strokeColor: st.color,
        strokeWeight: 5,
        strokeOpacity: 0.9,
        lineJoin: 'round',
        showDir: true,
        borderWeight: 2,
        strokeStyle: st.routeSource === 'estimated' ? 'dashed' : 'solid',
      });
      added.push(polyline);
    });

    // 3. 竞品红点图层
    if (showCompetitors) {
      for (const spot of schedule.allCandidates) {
        for (const comp of spot.competitors ?? []) {
          if (!Number.isFinite(comp.lng) || !Number.isFinite(comp.lat)) continue;
          const dot = new AMap.CircleMarker({
            center: [comp.lng, comp.lat],
            radius: 5,
            fillColor: '#F43F5E',
            fillOpacity: 0.85,
            strokeColor: '#FFF1F2',
            strokeWeight: 1,
          });
          added.push(dot);
        }
      }
    }

    // 4. 三段主推荐 Marker
    schedule.stops.forEach((st, idx) => {
      const isFocused = activeSlotId === st.slotId;
      const shieldBadge = st.spot.indoorCapable ? '🛡 避雨' : `${idx + 1}`;
      const content = document.createElement('div');
      content.className = 'cursor-pointer select-none';
      content.innerHTML = `
        <div style="
          display:flex;align-items:center;gap:6px;
          padding:5px 10px;border-radius:9999px;
          background:rgba(9,14,26,0.92);
          border:2px solid ${st.color};
          box-shadow:0 8px 24px rgba(0,0,0,0.45)${isFocused ? `, 0 0 18px ${st.color}` : ''};
          transform:${isFocused ? 'scale(1.08)' : 'scale(1)'};
          transition:transform .2s;
          white-space:nowrap;
        ">
          <span style="
            font-size:11px;font-weight:700;padding:1px 6px;border-radius:9999px;
            background:${st.color};color:#090E1A;
          ">${shieldBadge}</span>
          <span style="font-size:12px;font-weight:600;color:#F8FAFC;">${st.spot.name}</span>
          <span style="font-size:11px;font-weight:700;color:#34D399;">¥${st.financials.netProfit}</span>
        </div>
      `;
      const marker = new AMap.Marker({
        position: [st.spot.lng, st.spot.lat],
        content,
        anchor: 'bottom-center',
        zIndex: isFocused ? 200 : 120 + idx,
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
        [100, 100, 180, 100]
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, mapReady, selectedHour, showCompetitors, activeSlotId]);

  const project = useMemo(() => {
    if (!schedule) return null;
    return computeSvgProjection(schedule.allCandidates, schedule.center);
  }, [schedule]);

  const useFallbackCanvas = !shouldUseAmap || Boolean(mapLoadError);

  return (
    <section className="relative flex-1 min-w-0 h-full overflow-hidden bg-[#060B16]">
      {/* Real AMap 3D Canvas */}
      {!useFallbackCanvas && <div ref={mapContainerRef} className="w-full h-full" />}

      {/* Interactive Tactical GCJ-02 Fallback Canvas (when NEXT_PUBLIC_AMAP_JS_KEY not yet set) */}
      {useFallbackCanvas && schedule && project && (
        <div className="relative w-full h-full overflow-hidden select-none">
          {/* Subtle glowing tactical grid */}
          <div
            className="absolute inset-0 opacity-35"
            style={{
              backgroundImage:
                'radial-gradient(circle at 28% 35%, rgba(6,182,212,0.22), transparent 46%), radial-gradient(circle at 72% 60%, rgba(168,85,247,0.2), transparent 44%), linear-gradient(rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.08) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 100% 100%, 42px 42px, 42px 42px',
              transform: viewMode === '3D' ? 'perspective(1100px) rotateX(18deg) scale(1.06)' : 'none',
              transformOrigin: 'center 58%',
              transition: 'transform 0.5s ease',
            }}
          />

          {/* SVG Routes & Heat Rings */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {/* Transfer routes */}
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
                  strokeWidth="0.6"
                  strokeDasharray="1.4 1"
                  opacity="0.92"
                />
              );
            })}
          </svg>

          {/* All Candidate Tidal Nodes */}
          {schedule.allCandidates.map((spot) => {
            const p = project(spot.lng, spot.lat);
            const tidalVal = spot.tidalProfile[selectedHour] ?? 30;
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
                {/* Tidal Halo */}
                <div
                  className={`rounded-full pointer-events-none transition-all duration-500 ${selectedStop ? 'animate-pulse-ring' : ''}`}
                  style={{
                    width: `${size}px`,
                    height: `${size}px`,
                    background: `radial-gradient(circle, ${glowColor}55 0%, ${glowColor}10 60%, transparent 72%)`,
                  }}
                />
                {/* Minor Candidate Label */}
                {!selectedStop && (
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-slate-900"
                      style={{ backgroundColor: spot.indoorCapable ? '#10B981' : '#64748B' }}
                    />
                    <span className="mt-0.5 text-[10px] text-slate-400 whitespace-nowrap bg-slate-950/65 px-1 rounded">
                      {spot.name.slice(0, 6)}
                      {spot.indoorCapable ? ' 🛡' : ''}
                    </span>
                  </div>
                )}

                {/* Competitor Dots */}
                {showCompetitors &&
                  (spot.competitors ?? []).slice(0, 5).map((comp, ci) => {
                    const angle = (ci / 5) * Math.PI * 2;
                    const ox = Math.cos(angle) * 26;
                    const oy = Math.sin(angle) * 20;
                    return (
                      <span
                        key={`${spot.id}-c-${ci}`}
                        title={`竞品: ${comp.name}`}
                        className="absolute w-2 h-2 rounded-full bg-rose-500 border border-rose-100 shadow-sm shadow-rose-500/80"
                        style={{ left: `calc(50% + ${ox}px)`, top: `calc(50% + ${oy}px)` }}
                      />
                    );
                  })}
              </div>
            );
          })}

          {/* Primary 3 Scheduled Stop Markers */}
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
                <span className="text-xs font-semibold text-white whitespace-nowrap">
                  {st.spot.name}
                </span>
                <span className="text-[11px] font-bold text-emerald-400">
                  ¥{st.financials.netProfit}
                </span>
              </button>
            );
          })}

          {/* Non-blocking Mode Banner */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full glass-panel text-[11px] text-amber-200 border border-amber-500/35">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              {mapLoadError
                ? `高德地图暂未加载（${mapLoadError}），已切换战术投影底图`
                : '当前为 GCJ-02 战术投影底图 · 在 .env.local 填入高德 JS Key 即可解锁真实 3D 建筑地图'}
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

      {/* Floating KPI Strip */}
      {schedule && (
        <div className="absolute top-14 sm:top-4 left-4 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
          <div className="glass-panel rounded-xl px-3.5 py-2 flex items-center gap-2.5 pointer-events-auto">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-[10px] text-slate-400">全天预估净利</div>
              <div className="text-sm font-bold text-emerald-400 tabular-nums">
                ¥{schedule.kpis.totalNetProfit.toLocaleString()}
              </div>
            </div>
          </div>
          <div className="glass-panel rounded-xl px-3.5 py-2 flex items-center gap-2.5 pointer-events-auto">
            <Users className="w-4 h-4 text-cyan-400" />
            <div>
              <div className="text-[10px] text-slate-400">预估曝光客流</div>
              <div className="text-sm font-bold text-white tabular-nums">
                {schedule.kpis.totalExposure.toLocaleString()}
              </div>
            </div>
          </div>
          <div className="glass-panel rounded-xl px-3.5 py-2 flex items-center gap-2.5 pointer-events-auto">
            <Route className="w-4 h-4 text-amber-400" />
            <div>
              <div className="text-[10px] text-slate-400">转场里程 / 耗时</div>
              <div className="text-sm font-bold text-white tabular-nums">
                {schedule.kpis.totalTransferKm} km · {schedule.kpis.totalTransferMin} 分
              </div>
            </div>
          </div>
          {schedule.weather.isRainy && (
            <div className="rounded-xl px-3 py-2 flex items-center gap-1.5 bg-rose-500/20 border border-rose-500/50 text-rose-200 text-xs font-semibold pointer-events-auto backdrop-blur">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <span>避雨 Plan B: {schedule.kpis.indoorStopsCount}/3 室内载体</span>
            </div>
          )}
        </div>
      )}

      {/* Map Layer Controls */}
      <div className="absolute top-4 right-4 z-20 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => onChangeViewMode(viewMode === '3D' ? '2D' : '3D')}
          className="glass-panel px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer"
          title="切换 2D/3D 视角"
        >
          {viewMode === '3D' ? <Box className="w-3.5 h-3.5 text-cyan-400" /> : <Square className="w-3.5 h-3.5 text-slate-400" />}
          <span>{viewMode}</span>
        </button>
        <button
          type="button"
          onClick={onToggleCompetitors}
          className={`glass-panel px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer border ${
            showCompetitors
              ? 'border-rose-500/60 text-rose-300 bg-rose-500/15'
              : 'text-slate-300 hover:text-white'
          }`}
          title="显隐 500m 同业竞品红点层"
        >
          {showCompetitors ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span>竞品层</span>
        </button>
        <div className="glass-panel px-2.5 py-1.5 rounded-lg text-[10px] text-slate-400 flex items-center gap-1">
          <Layers className="w-3 h-3 text-amber-400" />
          <span>{String(selectedHour).padStart(2, '0')}:00</span>
        </div>
      </div>

      {/* Bottom 24h Tidal Timeline + Primary Action Buttons */}
      <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col gap-2">
        {schedule && (
          <div className="glass-panel rounded-2xl px-4 py-2.5 shadow-2xl shadow-black/40">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? '暂停潮汐动画' : '播放 24 小时潮汐动画'}
                  className="w-7 h-7 rounded-full bg-cyan-500 text-slate-950 flex items-center justify-center hover:bg-cyan-400 transition cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                </button>
                <span className="text-xs font-semibold text-white">
                  24h 动态潮汐轴
                </span>
                <span className="text-xs font-bold text-cyan-300 tabular-nums">
                  {String(selectedHour).padStart(2, '0')}:00
                </span>
              </div>

              {/* Quick Slot Jumpers */}
              <div className="flex items-center gap-1.5">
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
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                        active ? 'text-slate-950 font-bold' : 'text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                      style={
                        active
                          ? { backgroundColor: slot.color, borderColor: slot.color }
                          : undefined
                      }
                    >
                      {slot.shortLabel} {slot.timeRange.split('–')[0]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Recharts 24h Curve */}
            <div className="h-14 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={schedule.hourlyTidal} margin={{ top: 4, right: 6, left: 6, bottom: 0 }}>
                  <defs>
                    <linearGradient id="tidalGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#06B6D4" stopOpacity={0.55} />
                      <stop offset="100%" stopColor="#06B6D4" stopOpacity={0.02} />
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
                      backgroundColor: 'rgba(9,14,26,0.95)',
                      border: '1px solid rgba(148,163,184,0.25)',
                      borderRadius: '8px',
                      fontSize: '11px',
                    }}
                    formatter={(value: number) => [`热度 ${value}`, '综合潮汐']}
                  />
                  <ReferenceLine
                    x={`${String(selectedHour).padStart(2, '0')}:00`}
                    stroke="#F59E0B"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="combined"
                    stroke="#06B6D4"
                    strokeWidth={2}
                    fill="url(#tidalGrad)"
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
              className="w-full accent-cyan-400 h-1.5 cursor-pointer mt-1"
            />
          </div>
        )}

        {/* Primary CTA Row */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenPersonalMap}
            disabled={!schedule}
            className="flex-1 min-w-[200px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-cyan-500/25 transition cursor-pointer"
          >
            <Navigation className="w-4 h-4" />
            <span>一键生成高德专属出摊地图（MCP 2.0）</span>
          </button>
          <button
            type="button"
            onClick={onExportMarkdown}
            disabled={!schedule}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl glass-panel hover:bg-slate-800/90 disabled:opacity-50 text-slate-100 text-xs sm:text-sm font-medium transition cursor-pointer"
          >
            <FileDown className="w-4 h-4 text-emerald-400" />
            <span>导出今日出摊执行单</span>
          </button>
        </div>
      </div>
    </section>
  );
}
