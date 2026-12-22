'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
  ShieldAlert,
  Sparkles,
  TrafficCone,
  SlidersHorizontal,
  Compass,
  PanelRightClose,
  PanelRightOpen,
  Check,
} from 'lucide-react';
import {
  BorderTrail,
  MagneticButton,
  SlidingNumber,
  SpringPill,
} from '@/components/motion/Primitives';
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
  drawerOpen: boolean;
  insightsBySpotId: Record<string, QianyuInsightResult>;
  flyTarget: { lng: number; lat: number; zoom?: number; seq: number } | null;
  onChangeHour: (h: number) => void;
  onTogglePlay: () => void;
  onToggleCompetitors: () => void;
  onToggleTraffic: () => void;
  onChangeViewMode: (m: '2D' | '3D') => void;
  onChangeRouteStrategy: (s: RouteStrategy) => void;
  onToggleDrawer: () => void;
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
  畅通: '#34D399',
  缓行: '#F59E0B',
  拥堵: '#F97316',
  严重拥堵: '#FB7185',
  未知: '#38BDF8',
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
  drawerOpen,
  insightsBySpotId,
  flyTarget,
  onChangeHour,
  onTogglePlay,
  onToggleCompetitors,
  onToggleTraffic,
  onChangeViewMode,
  onChangeRouteStrategy,
  onToggleDrawer,
  onSelectSlot,
  onOpenPersonalMap,
  onExportMarkdown,
  onOpenConfigHelp,
}: AmapSandboxProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const strategyPopoverRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const trafficLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const overlaysRef = useRef<any[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  const jsKey =
    (process.env.NEXT_PUBLIC_AMAP_JS_KEY || '').trim() ||
    (health?.amapJsPublicKey || '').trim();
  const shouldUseAmap = Boolean(jsKey && (health?.amapJsKey ?? true));

  // 初始化高德 3D 地图 + 实时路况图层
  useEffect(() => {
    if (!shouldUseAmap || !mapContainerRef.current) return;
    let cancelled = false;

    loadAmapScript(jsKey)
      .then(() => {
        if (cancelled || !mapContainerRef.current || !window.AMap) return;
        const center = schedule?.center ?? [121.4737, 31.2304];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let map: any;
        try {
          map = new window.AMap.Map(mapContainerRef.current, {
            viewMode,
            pitch: viewMode === '3D' ? 48 : 0,
            zoom: 12.2,
            center,
            mapStyle: 'amap://styles/darkblue',
            showBuildingBlock: true,
          });
        } catch (err3d) {
          console.warn('AMap 3D init failed, retrying in 2D mode:', err3d);
          map = new window.AMap.Map(mapContainerRef.current, {
            viewMode: '2D',
            pitch: 0,
            zoom: 12.2,
            center,
            mapStyle: 'amap://styles/darkblue',
          });
        }
        try {
          if (window.AMap.Scale) {
            map.addControl(new window.AMap.Scale());
          }
        } catch (errCtrl) {
          console.warn('AMap Scale control failed:', errCtrl);
        }
        try {
          if (window.AMap.TileLayer?.Traffic) {
            const trafficLayer = new window.AMap.TileLayer.Traffic({
              autoRefresh: true,
              interval: 180,
              opacity: 0.72,
            });
            if (showTraffic) map.add(trafficLayer);
            trafficLayerRef.current = trafficLayer;
          }
        } catch (errTraffic) {
          console.warn('AMap Traffic layer failed:', errTraffic);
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
        try {
          mapRef.current.destroy();
        } catch {
          // ignore destroy errors during unmount
        }
        mapRef.current = null;
      }
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldUseAmap, jsKey]);

  // 右侧抽屉折叠/展开后通知高德地图自适应画布尺寸
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const safeResize = () => {
      try {
        map.resize?.();
      } catch (err) {
        console.warn('AMap resize failed:', err);
      }
    };
    const t1 = window.setTimeout(safeResize, 60);
    const t2 = window.setTimeout(safeResize, 240);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [drawerOpen, mapReady]);

  // 实时路况图层显隐
  useEffect(() => {
    const map = mapRef.current;
    const layer = trafficLayerRef.current;
    if (!map || !layer) return;
    try {
      if (showTraffic) map.add(layer);
      else map.remove(layer);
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

  // 重绘覆盖物：千舆15分钟步行等时圈 + 动态潮汐光晕 + TMC路况着色驾车线 + 竞品红点 + 黑曜石标牌 Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !window.AMap || !schedule) return;

    try {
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
            fillOpacity: 0.14,
            strokeColor: '#2DD4BF',
            strokeWeight: 1.5,
            strokeStyle: 'dashed',
            strokeOpacity: 0.8,
            zIndex: 60,
          });
          added.push(polygon);
        }
      }

      // 2. 全城候选点动态潮汐光晕圈
      for (const spot of schedule.allCandidates) {
        const tidalVal = getAdjustedHourlyTidal(spot, selectedHour, schedule.dayType);
        const isSelected = schedule.stops.some((s) => s.spot.id === spot.id);
        const radius = Math.round(170 + tidalVal * (isSelected ? 7 : 3.6));
        const fillColor = spot.indoorCapable
          ? '#34D399'
          : tidalVal >= 80
            ? '#F59E0B'
            : tidalVal >= 55
              ? '#38BDF8'
              : '#475569';
        const circle = new AMap.Circle({
          center: [spot.lng, spot.lat],
          radius,
          fillColor,
          fillOpacity: isSelected ? 0.18 : 0.08,
          strokeColor: fillColor,
          strokeOpacity: isSelected ? 0.52 : 0.16,
          strokeWeight: isSelected ? 1.5 : 1,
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
                strokeWeight: 5,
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
              strokeWeight: 4,
              strokeOpacity: 0.9,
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
                radius: 3.8,
                fillColor: '#FB7185',
                fillOpacity: 0.82,
                strokeColor: '#070A10',
                strokeWeight: 1,
              })
            );
          }
        }
      }

      // 5. 黑曜石悬浮标牌 Marker（带锚尖与聚焦光晕）
      schedule.stops.forEach((st, idx) => {
        const isFocused = activeSlotId === st.slotId;
        const badgeText = st.spot.indoorCapable ? 'B' : `${idx + 1}`;
        const content = document.createElement('div');
        content.className = 'cursor-pointer select-none';
        content.innerHTML = `
          <div style="display:flex;flex-direction:column;align-items:center;transform:${isFocused ? 'scale(1.06) translateY(-2px)' : 'scale(1)'};transition:transform .18s ease;">
            <div style="
              display:flex;align-items:center;gap:7px;
              padding:5px 10px 5px 6px;border-radius:9999px;
              background:rgba(10,14,22,0.92);
              backdrop-filter:blur(12px);
              border:1px solid ${isFocused ? st.color : 'rgba(255,255,255,0.16)'};
              box-shadow:inset 0 1px 0 rgba(255,255,255,0.1),0 10px 24px -6px rgba(0,0,0,0.72)${isFocused ? `, 0 0 0 3px ${st.color}28, 0 0 22px -4px ${st.color}99` : ''};
              white-space:nowrap;
            ">
              <span style="
                width:19px;height:19px;display:inline-flex;align-items:center;justify-content:center;
                font-size:10px;font-weight:800;border-radius:9999px;
                background:${st.color};color:#070A10;
                font-variant-numeric:tabular-nums;
              ">${badgeText}</span>
              <span style="font-size:12px;font-weight:600;color:#F1F5F9;letter-spacing:-0.01em;">${st.spot.name}</span>
              <span style="width:1px;height:11px;background:rgba(255,255,255,0.12);"></span>
              <span style="font-size:11px;font-weight:700;color:#34D399;font-variant-numeric:tabular-nums;">¥${st.financials.netProfit}</span>
            </div>
            <div style="
              width:0;height:0;
              border-left:5px solid transparent;
              border-right:5px solid transparent;
              border-top:5px solid ${isFocused ? st.color : 'rgba(10,14,22,0.92)'};
              margin-top:-1px;
            "></div>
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

      if (!flyTarget && AMap.Marker) {
        const markers = added.filter((item) => item instanceof AMap.Marker);
        if (markers.length > 0) {
          map.setFitView(markers, false, [95, 95, 195, 95]);
        }
      }
    } catch (err) {
      console.warn('AMap overlay rendering failed:', err);
      setMapLoadError((err as Error)?.message || '覆盖物渲染异常');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, mapReady, selectedHour, showCompetitors, showTraffic, activeSlotId, insightsBySpotId]);

  const project = useMemo(() => {
    if (!schedule) return null;
    return computeSvgProjection(schedule.allCandidates, schedule.center);
  }, [schedule]);

  const useFallbackCanvas = !shouldUseAmap || Boolean(mapLoadError);

  const handlePickStrategy = (id: RouteStrategy) => {
    onChangeRouteStrategy(id);
    const el = strategyPopoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    el?.hidePopover?.();
  };

  return (
    <section className="relative flex-1 min-w-0 h-full overflow-hidden bg-[#070a10]">
      {!useFallbackCanvas && <div ref={mapContainerRef} className="w-full h-full" />}

      {/* Seamless edge vignette + subtle aurora atmospheric edge */}
      <div className="map-vignette absolute inset-0 z-10" aria-hidden="true" />
      <div className="aurora-edge absolute inset-0 z-10" aria-hidden="true" />

      {/* 降级战术测绘底图 */}
      {useFallbackCanvas && schedule && project && (
        <div className="relative w-full h-full overflow-hidden select-none">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage:
                'radial-gradient(circle at 26% 36%, rgba(56,189,248,0.14), transparent 44%), radial-gradient(circle at 74% 62%, rgba(167,139,250,0.12), transparent 42%), radial-gradient(rgba(148,163,184,0.22) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 100% 100%, 28px 28px',
              transform: viewMode === '3D' ? 'perspective(1100px) rotateX(16deg) scale(1.06)' : 'none',
              transformOrigin: 'center 58%',
              transition: 'transform 0.5s ease',
            }}
          />

          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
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
                  fill="rgba(20,184,166,0.15)"
                  stroke="#2DD4BF"
                  strokeWidth="0.35"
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
                  strokeWidth="0.55"
                  strokeDasharray="1.3 0.9"
                  opacity="0.9"
                />
              );
            })}
          </svg>

          {schedule.allCandidates.map((spot) => {
            const p = project(spot.lng, spot.lat);
            const tidalVal = getAdjustedHourlyTidal(spot, selectedHour, schedule.dayType);
            const selectedStop = schedule.stops.find((s) => s.spot.id === spot.id);
            const size = Math.round(28 + tidalVal * (selectedStop ? 1.15 : 0.6));
            const glowColor = selectedStop
              ? selectedStop.color
              : spot.indoorCapable
                ? '#34D399'
                : tidalVal >= 75
                  ? '#F59E0B'
                  : '#38BDF8';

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
                    background: `radial-gradient(circle, ${glowColor}44 0%, ${glowColor}0E 60%, transparent 72%)`,
                  }}
                />
                {!selectedStop && (
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none">
                    <span
                      className="w-2 h-2 rounded-full ring-2 ring-[#070a10]"
                      style={{ backgroundColor: spot.indoorCapable ? '#34D399' : '#64748B' }}
                    />
                    <span className="mt-1 text-[10px] text-slate-400 whitespace-nowrap bg-[#070a10]/75 px-1.5 py-0.5 rounded">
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
                  borderColor: focused ? st.color : 'rgba(255,255,255,0.16)',
                  boxShadow: focused
                    ? `0 0 0 3px ${st.color}28, 0 0 22px -4px ${st.color}88`
                    : '0 10px 24px -6px rgba(0,0,0,0.72)',
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-full bg-[#0a0e16]/92 backdrop-blur-md border text-left transition-transform cursor-pointer ${
                  focused ? 'scale-105 z-30' : 'hover:scale-105'
                }`}
              >
                <span
                  className="w-[18px] h-[18px] flex items-center justify-center text-[10px] font-extrabold rounded-full text-[#070a10] font-mono-num"
                  style={{ backgroundColor: st.color }}
                >
                  {st.spot.indoorCapable ? 'B' : idx + 1}
                </span>
                <span className="text-[12px] font-semibold text-slate-100 whitespace-nowrap">{st.spot.name}</span>
                <span className="h-2.5 w-px bg-white/[0.12]" aria-hidden="true" />
                <span className="text-[11px] font-bold text-emerald-400 font-mono-num">¥{st.financials.netProfit}</span>
              </button>
            );
          })}

          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full hud-panel text-[11px] text-amber-200 border border-amber-400/25">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              {mapLoadError
                ? `高德地图加载失败（${mapLoadError}），已切换战术投影底图`
                : '配置高德 JS Key 后解锁真实 3D 建筑地图与实时路况图层'}
            </span>
            <button
              type="button"
              onClick={onOpenConfigHelp}
              className="underline text-sky-300 hover:text-sky-200 cursor-pointer shrink-0"
            >
              配置指引
            </button>
          </div>
        </div>
      )}

      {/* Top-Left Unified Cockpit HUD KPI Strip */}
      {schedule && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          className="absolute top-3.5 left-3.5 z-20 flex items-center gap-2 pointer-events-none flex-wrap max-w-[calc(100%-260px)]"
        >
          <div className="hud-panel rounded-xl flex items-center divide-x divide-white/[0.08] pointer-events-auto">
            <div className="px-3.5 py-2">
              <div className="text-[10px] text-slate-400 leading-none">全天净利</div>
              <div className="text-[15px] font-semibold text-emerald-400 leading-tight mt-1">
                <SlidingNumber value={schedule.kpis.totalNetProfit} prefix="¥" />
              </div>
            </div>
            <div className="px-3.5 py-2">
              <div className="text-[10px] text-slate-400 leading-none">曝光客流</div>
              <div className="text-[15px] font-semibold text-slate-50 leading-tight mt-1">
                <SlidingNumber value={schedule.kpis.totalExposure} />
              </div>
            </div>
            <div className="px-3.5 py-2 hidden sm:block">
              <div className="text-[10px] text-slate-400 leading-none flex items-center gap-1.5">
                <span>转场</span>
                <span className="text-sky-300/90 font-medium">{schedule.routeQuality.rating}</span>
              </div>
              <div className="text-[15px] font-semibold text-slate-50 leading-tight mt-1 flex items-baseline gap-1">
                <SlidingNumber
                  value={schedule.kpis.totalTransferKm}
                  decimals={1}
                  useGrouping={false}
                  suffix="km"
                />
                <span className="text-[11px] font-normal text-slate-400">
                  <SlidingNumber value={schedule.kpis.totalTransferMin} suffix="分" useGrouping={false} />
                </span>
              </div>
            </div>
          </div>

          <AnimatePresence>
            {schedule.weather.isRainy && (
              <motion.div
                key="rain-alert-badge"
                initial={{ opacity: 0, scale: 0.9, x: -6 }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                exit={{ opacity: 0, scale: 0.9, x: -6 }}
                transition={{ type: 'spring', stiffness: 360, damping: 26 }}
                className="hud-panel rounded-xl px-2.5 py-2 flex items-center gap-1.5 border border-rose-400/35 text-rose-200 text-[11px] font-medium pointer-events-auto"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>室内避雨 {schedule.kpis.indoorStopsCount}/3</span>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}

      {/* Top-Right Compact Layer Toolbar + Drawer Collapse + Anchored Popover */}
      <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-1.5">
        <div className="hud-panel rounded-xl p-1 flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onChangeViewMode(viewMode === '3D' ? '2D' : '3D')}
            className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-300 hover:text-slate-50 hover:bg-white/[0.06] flex items-center gap-1 cursor-pointer"
            title="切换 2D/3D 视角"
          >
            {viewMode === '3D' ? <Box className="w-3.5 h-3.5 text-sky-300" /> : <Square className="w-3.5 h-3.5 text-slate-400" />}
            <span className="font-mono-num">{viewMode}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTraffic}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              showTraffic
                ? 'bg-emerald-500/18 text-emerald-300'
                : 'text-slate-300 hover:text-slate-50 hover:bg-white/[0.06]'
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
                ? 'bg-rose-500/16 text-rose-300'
                : 'text-slate-300 hover:text-slate-50 hover:bg-white/[0.06]'
            }`}
            title="显隐 500m 同业竞品红点层"
          >
            {showCompetitors ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>竞品</span>
          </button>
          <div className="h-3.5 w-px bg-white/[0.09] mx-0.5" aria-hidden="true" />
          <button
            id="strategy-trigger"
            type="button"
            popoverTarget="strategy-popover"
            className="px-2 py-1 rounded-lg text-[11px] font-medium text-sky-200 hover:bg-white/[0.06] flex items-center gap-1 cursor-pointer"
            title="高德驾车 v5 路线策略"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden sm:inline">
              {ROUTE_STRATEGIES.find((s) => s.id === routeStrategy)?.label}
            </span>
          </button>
          <div className="h-3.5 w-px bg-white/[0.09] mx-0.5 hidden lg:block" aria-hidden="true" />
          <button
            type="button"
            onClick={onToggleDrawer}
            aria-label={drawerOpen ? '收起右侧指挥面板' : '展开右侧指挥面板'}
            title={drawerOpen ? '收起面板进入全屏地图' : '展开右侧指挥面板'}
            className="hidden lg:flex p-1.5 rounded-lg text-slate-300 hover:text-slate-50 hover:bg-white/[0.06] cursor-pointer"
          >
            {drawerOpen ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5 text-sky-300" />}
          </button>
        </div>

        {/* Native HTML Popover anchored directly beneath #strategy-trigger */}
        <div
          id="strategy-popover"
          ref={strategyPopoverRef}
          popover="auto"
          className="surface-modal rounded-xl p-2 w-60 text-slate-100"
        >
          <div className="flex items-center gap-1.5 px-2 pb-2 mb-1 border-b border-white/[0.07] text-[11px] font-medium text-slate-300">
            <Compass className="w-3.5 h-3.5 text-sky-300" />
            <span>高德驾车 v5 路线策略</span>
          </div>
          <div className="space-y-0.5">
            {ROUTE_STRATEGIES.map((st) => {
              const active = routeStrategy === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handlePickStrategy(st.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-[12px] cursor-pointer flex items-center justify-between ${
                    active
                      ? 'bg-sky-400/14 text-sky-100 border border-sky-400/35'
                      : 'hover:bg-white/[0.05] text-slate-200 border border-transparent'
                  }`}
                >
                  <div>
                    <div className="font-medium leading-tight">{st.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{st.desc}</div>
                  </div>
                  {active && <Check className="w-3.5 h-3.5 text-sky-300 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Centered Compact Floating Bottom Dock */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 z-20 flex justify-center pointer-events-none">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 28, delay: 0.08 }}
          className="hud-panel pointer-events-auto w-full max-w-[920px] rounded-2xl px-3.5 py-2.5 space-y-1.5"
        >
          {/* Row 1: Playback + Clock + Slot Chips + Primary CTAs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MagneticButton
                type="button"
                strength={3.5}
                onClick={onTogglePlay}
                aria-label={isPlaying ? '暂停潮汐动画' : '播放 24 小时潮汐动画'}
                className="w-7 h-7 rounded-full bg-slate-100 hover:bg-white text-[#070a10] flex items-center justify-center cursor-pointer shadow-sm shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </MagneticButton>
              <span className="text-[15px] font-semibold text-slate-50 tracking-tight">
                <SlidingNumber value={selectedHour} padStart={2} useGrouping={false} suffix=":00" />
              </span>
              <span className="h-3.5 w-px bg-white/[0.1] hidden sm:inline-block" aria-hidden="true" />
              <div className="segment-well hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg">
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
                      className={`relative flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[11px] font-medium cursor-pointer ${
                        active
                          ? 'text-slate-50 font-semibold'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {active && (
                        <SpringPill
                          layoutId="dock-slot-pill"
                          className="bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1.5">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: slot.color, opacity: active ? 1 : 0.45 }}
                          aria-hidden="true"
                        />
                        <span>{slot.shortLabel}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onExportMarkdown}
                disabled={!schedule}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] disabled:opacity-45 text-slate-200 text-[12px] font-medium cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5 text-slate-400" />
                <span>导出</span>
              </button>
              <div className="relative rounded-lg">
                <MagneticButton
                  type="button"
                  strength={3}
                  onClick={onOpenPersonalMap}
                  disabled={!schedule}
                  className="relative overflow-hidden flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 disabled:opacity-45 text-[#070a10] text-[12px] font-semibold shadow-[0_0_22px_-6px_rgba(56,189,248,0.72)] cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">生成高德专属地图</span>
                </MagneticButton>
                {schedule && (
                  <BorderTrail
                    color="#e0f2fe"
                    size={42}
                    duration={3.8}
                    radius={8}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Row 2: Compact 44px Tidal Area Curve + Hairline Range Slider */}
          {schedule && (
            <div className="space-y-0.5">
              <div className="h-[44px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={schedule.hourlyTidal} margin={{ top: 4, right: 16, left: 16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="tidalGradObsidian" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38BDF8" stopOpacity={0.38} />
                        <stop offset="65%" stopColor="#38BDF8" stopOpacity={0.08} />
                        <stop offset="100%" stopColor="#38BDF8" stopOpacity={0} />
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
                        backgroundColor: 'rgba(11,15,23,0.96)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: '8px',
                        fontSize: '11px',
                        color: '#F1F5F9',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
                      }}
                      formatter={(value: number) => [`热度 ${value}`, '综合潮汐']}
                    />
                    <ReferenceLine
                      x={`${String(selectedHour).padStart(2, '0')}:00`}
                      stroke="#F1F5F9"
                      strokeOpacity={0.75}
                      strokeWidth={1.5}
                      strokeDasharray="2 2"
                    />
                    <Area
                      type="monotone"
                      dataKey="combined"
                      stroke="#38BDF8"
                      strokeWidth={1.75}
                      fill="url(#tidalGradObsidian)"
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
                className="obsidian-range block"
              />
            </div>
          )}
        </motion.div>
      </div>
    </section>
  );
}
