'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { CheckCircle2, XCircle, X, KeyRound } from 'lucide-react';
import { AmapSandbox } from '@/components/AmapSandbox';
import { CustomBusinessModal } from '@/components/CustomBusinessModal';
import { PersonalMapModal } from '@/components/PersonalMapModal';
import { ChatMessage, RightDrawer } from '@/components/RightDrawer';
import { TopBar } from '@/components/TopBar';
import { BUSINESS_PROFILES, TIME_SLOT_MAP } from '@/data/presets';
import {
  AnalyzeBusinessResponse,
  ApiTelemetryItem,
  BusinessProfile,
  BusinessType,
  CopilotResponse,
  DayType,
  HealthStatus,
  MapCommand,
  PersonalMapResult,
  PresetBusinessType,
  QianyuInsightResult,
  RoiParams,
  RouteStrategy,
  ScheduleResponse,
  TimeSlotId,
  WeatherMode,
} from '@/types/popup';

function buildMarkdownReport(schedule: ScheduleResponse): string {
  const prof = schedule.activeProfile;
  const dayLabel = schedule.dayType === 'holiday' ? '周末/节假日' : '工作日';
  const rows = schedule.stops
    .map(
      (s, i) =>
        `### ${i + 1}. ${s.slotLabel}（${s.timeRange}）— ${s.spot.name}\n` +
        `- **地址**：${s.spot.district} ${s.spot.address}（坐标 GCJ-02: \`${s.spot.lng}, ${s.spot.lat}\`）\n` +
        `- **载体属性**：${s.spot.indoorCapable ? '室内避雨 Plan B' : '室外合法外摆'} ｜ ${s.spot.complianceNote}\n` +
        `- **停靠与装卸**：${s.spot.parkingNote}\n` +
        `- **核心指标**：综合评分 **${s.score.totalScore}** ｜ 潮汐分 ${s.score.tidalScore}/45 ｜ 500m 竞品 ${s.spot.competitorCount} 家\n` +
        `- **精算结果**：建议备货 **${s.financials.recommendedStock}${prof.stockUnit}** ｜ 营收 ¥${s.financials.revenue} ｜ 预估净利 **¥${s.financials.netProfit}**\n` +
        (s.transferFromPrevMin > 0
          ? `- **转场路线**：距上一段 ${s.transferFromPrevKm} km，驾车约 ${s.transferFromPrevMin} 分钟${typeof s.trafficLights === 'number' ? `（${s.trafficLights} 个红绿灯）` : ''}（油电 ¥${s.financials.transferCost}）\n`
          : '')
    )
    .join('\n');

  return (
    `# 逐潮 TidePulse · 今日出摊执行单\n\n` +
    `- **城市**：${schedule.city}\n` +
    `- **潮汐日类型**：${dayLabel}\n` +
    `- **业态**：${prof.label}${prof.customDescription ? `（${prof.customDescription}）` : ''}\n` +
    `- **路线评级**：${schedule.routeQuality.rating}（顺路度 ${Math.round(schedule.routeQuality.zigzagRatio * 100)}%）\n` +
    `- **天气**：${schedule.weather.condition} ${schedule.weather.temperature}℃${schedule.weather.isRainy ? '（已启用暴雨避雨 Plan B）' : ''}\n` +
    `- **全天汇总**：预估净利 **¥${schedule.kpis.totalNetProfit}** ｜ 总营收 ¥${schedule.kpis.totalRevenue} ｜ 总备货 ${schedule.kpis.totalStock}${prof.stockUnit} ｜ 总转场 ${schedule.kpis.totalTransferKm} km / ${schedule.kpis.totalTransferMin} 分钟\n\n` +
    `---\n\n${rows}\n---\n\n` +
    `## 业务决策建议\n` +
    schedule.evidence.businessLayer.map((x) => `- ${x}`).join('\n') +
    `\n\n> 生成时间：${new Date(schedule.generatedAt).toLocaleString('zh-CN')}\n`
  );
}

export default function HomePage() {
  const [city, setCity] = useState('上海');
  const [businessType, setBusinessType] = useState<BusinessType>('coffee_truck');
  const [customProfile, setCustomProfile] = useState<BusinessProfile | null>(null);
  const [dayType, setDayType] = useState<DayType>('workday');
  const [weatherMode, setWeatherMode] = useState<WeatherMode>('live');
  const [routeStrategy, setRouteStrategy] = useState<RouteStrategy>('32');
  const [roiParams, setRoiParams] = useState<RoiParams>(BUSINESS_PROFILES.coffee_truck.defaultRoi);
  const [pinnedStops, setPinnedStops] = useState<Partial<Record<TimeSlotId, string>>>({});
  const [schedule, setSchedule] = useState<ScheduleResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [health, setHealth] = useState<HealthStatus | undefined>(undefined);

  // Map & Timeline State
  const [selectedHour, setSelectedHour] = useState(9);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showCompetitors, setShowCompetitors] = useState(true);
  const [showTraffic, setShowTraffic] = useState(false);
  const [viewMode, setViewMode] = useState<'2D' | '3D'>('3D');
  const [activeSlotId, setActiveSlotId] = useState<TimeSlotId | null>('morning');
  const [flyTarget, setFlyTarget] = useState<{ lng: number; lat: number; zoom?: number; seq: number } | null>(null);

  // Drawer State
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<'plan' | 'copilot' | 'evidence'>('plan');
  const [insightsBySpotId, setInsightsBySpotId] = useState<Record<string, QianyuInsightResult>>({});
  const [loadingInsightSpotId, setLoadingInsightSpotId] = useState<string | null>(null);
  const [telemetryLog, setTelemetryLog] = useState<ApiTelemetryItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        '你好！我是「逐潮 · TidePulse」AI 空间调度官。你可以切换工作日/节假日潮汐、点击「自定义」输入任意餐饮业态让 AI 建模选点，或直接发指令联动左侧 3D 地图。',
    },
  ]);
  const [copilotLoading, setCopilotLoading] = useState(false);

  // Modals
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [personalMapOpen, setPersonalMapOpen] = useState(false);
  const [personalMapLoading, setPersonalMapLoading] = useState(false);
  const [personalMapResult, setPersonalMapResult] = useState<PersonalMapResult | null>(null);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const configDialogRef = useRef<HTMLDialogElement>(null);

  const activeProfile: BusinessProfile =
    businessType === 'custom' && customProfile
      ? customProfile
      : BUSINESS_PROFILES[businessType === 'custom' ? 'coffee_truck' : businessType];

  const appendTelemetry = useCallback((items: ApiTelemetryItem[]) => {
    setTelemetryLog((prev) => [...items, ...prev].slice(0, 50));
  }, []);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: HealthStatus) => setHealth(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const dialog = configDialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'any');
    if (configModalOpen && !dialog.open) dialog.showModal();
    else if (!configModalOpen && dialog.open) dialog.close();
  }, [configModalOpen]);

  useEffect(() => {
    const dialog = configDialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => { pressedOutside = isOutside(e); };
    const onUp = (e: PointerEvent) => { if (pressedOutside && isOutside(e)) dialog.close(); };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const fetchSchedule = useCallback(
    async (opts: {
      city: string;
      businessType: BusinessType;
      customProfile: BusinessProfile | null;
      dayType: DayType;
      weatherMode: WeatherMode;
      routeStrategy: RouteStrategy;
      roiParams: RoiParams;
      pinnedStops: Partial<Record<TimeSlotId, string>>;
    }) => {
      setLoading(true);
      try {
        const res = await fetch('/api/schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...opts,
            customProfile: opts.businessType === 'custom' ? opts.customProfile : undefined,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as ScheduleResponse;
        setSchedule(data);
        appendTelemetry(data.telemetry);
      } catch (err) {
        console.error('Failed to fetch schedule:', err);
      } finally {
        setLoading(false);
      }
    },
    [appendTelemetry]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSchedule({
        city,
        businessType,
        customProfile,
        dayType,
        weatherMode,
        routeStrategy,
        roiParams,
        pinnedStops,
      });
    }, 180);
    return () => clearTimeout(timer);
  }, [city, businessType, customProfile, dayType, weatherMode, routeStrategy, roiParams, pinnedStops, fetchSchedule]);

  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      setSelectedHour((h) => (h + 1) % 24);
    }, 950);
    return () => clearInterval(id);
  }, [isPlaying]);

  const handleSelectCity = (nextCity: string) => {
    setCity(nextCity);
    setPinnedStops({});
    setFlyTarget(null);
  };

  const handleSelectBusiness = (bt: PresetBusinessType) => {
    setBusinessType(bt);
    setRoiParams(BUSINESS_PROFILES[bt].defaultRoi);
    setPinnedStops({});
  };

  const handleCustomAnalyzed = (res: AnalyzeBusinessResponse) => {
    setCustomProfile(res.profile);
    setBusinessType('custom');
    setRoiParams(res.profile.defaultRoi);
    setPinnedStops({});
    setActiveTab('plan');
    setDrawerOpen(true);
    appendTelemetry([res.telemetry]);
  };

  const handleFocusSlot = (slotId: TimeSlotId) => {
    setActiveSlotId(slotId);
    setSelectedHour(TIME_SLOT_MAP[slotId].defaultHour);
    const stop = schedule?.stops.find((s) => s.slotId === slotId);
    if (stop) {
      setFlyTarget({ lng: stop.spot.lng, lat: stop.spot.lat, zoom: 14.5, seq: Date.now() });
    }
  };

  const handleOpenPersonalMap = async () => {
    if (!schedule) return;
    setPersonalMapOpen(true);
    setPersonalMapLoading(true);
    setPersonalMapResult(null);
    try {
      const res = await fetch('/api/personal-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgName: `逐潮 · ${schedule.city}${schedule.activeProfile.shortLabel}路线`,
          stops: schedule.stops,
        }),
      });
      const data = (await res.json()) as PersonalMapResult;
      setPersonalMapResult(data);
      appendTelemetry([data.telemetry]);
    } catch (err) {
      console.error('Personal map failed:', err);
    } finally {
      setPersonalMapLoading(false);
    }
  };

  const handleExportMarkdown = () => {
    if (!schedule) return;
    const md = buildMarkdownReport(schedule);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `逐潮_${schedule.city}_${schedule.activeProfile.shortLabel}_执行单.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFetchInsight = async (spotId: string, includeIsochrone = false) => {
    const spot = schedule?.allCandidates.find((c) => c.id === spotId);
    if (!spot) return;
    setLoadingInsightSpotId(spotId);
    try {
      const res = await fetch('/api/qianyu-insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spot,
          businessType,
          customProfile: businessType === 'custom' ? customProfile : undefined,
          dayType,
          includeIsochrone,
        }),
      });
      const data = (await res.json()) as QianyuInsightResult;
      setInsightsBySpotId((prev) => ({ ...prev, [spotId]: data }));
      appendTelemetry([data.telemetry]);
      if (includeIsochrone) {
        setFlyTarget({ lng: spot.lng, lat: spot.lat, zoom: 14.2, seq: Date.now() });
      }
    } catch (err) {
      console.error('Qianyu insight failed:', err);
    } finally {
      setLoadingInsightSpotId(null);
    }
  };

  const executeMapCommands = (commands: MapCommand[]) => {
    for (const cmd of commands) {
      switch (cmd.type) {
        case 'fly_to':
          if (cmd.slotId) setActiveSlotId(cmd.slotId);
          setFlyTarget({ lng: cmd.lng, lat: cmd.lat, zoom: cmd.zoom ?? 14.6, seq: Date.now() + Math.random() });
          break;
        case 'set_weather':
          setWeatherMode(cmd.weatherMode);
          break;
        case 'set_day_type':
          setDayType(cmd.dayType);
          setPinnedStops({});
          break;
        case 'set_city':
          handleSelectCity(cmd.city);
          break;
        case 'set_business':
          handleSelectBusiness(cmd.businessType);
          break;
        case 'set_route_strategy':
          setRouteStrategy(cmd.strategy);
          break;
        case 'toggle_traffic':
          setShowTraffic(cmd.show);
          break;
        case 'fetch_isochrone': {
          const target = schedule?.stops.find((s) => s.slotId === cmd.slotId);
          if (target) {
            setActiveSlotId(cmd.slotId);
            void handleFetchInsight(target.spot.id, true);
          }
          break;
        }
        case 'pin_stop':
          setPinnedStops((prev) => ({ ...prev, [cmd.slotId]: cmd.spotId }));
          break;
        case 'set_hour':
          setSelectedHour(Math.max(0, Math.min(23, Math.round(cmd.hour))));
          break;
        case 'toggle_competitors':
          setShowCompetitors(cmd.show);
          break;
        case 'set_view_mode':
          setViewMode(cmd.mode);
          break;
        case 'open_personal_map':
          void handleOpenPersonalMap();
          break;
      }
    }
  };

  const handleSendCopilot = async (message: string) => {
    if (!schedule) return;
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', content: message };
    setChatMessages((prev) => [...prev, userMsg]);
    setActiveTab('copilot');
    setDrawerOpen(true);
    setCopilotLoading(true);
    try {
      const res = await fetch('/api/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, schedule }),
      });
      const data = (await res.json()) as CopilotResponse;
      appendTelemetry([data.telemetry]);
      if (data.mapCommands?.length > 0) {
        executeMapCommands(data.mapCommands);
      }
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          commandsCount: data.mapCommands?.length ?? 0,
          mode: data.mode,
          followUps: data.suggestedFollowUps,
        },
      ]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: `请求失败：${(err as Error).message}`,
        },
      ]);
    } finally {
      setCopilotLoading(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <TopBar
        city={city}
        businessType={businessType}
        customProfile={customProfile}
        dayType={dayType}
        weatherMode={weatherMode}
        weather={schedule?.weather}
        health={health}
        loading={loading}
        onSelectCity={handleSelectCity}
        onSelectBusiness={handleSelectBusiness}
        onOpenCustomBusiness={() => setCustomModalOpen(true)}
        onChangeDayType={(dt) => {
          setDayType(dt);
          setPinnedStops({});
        }}
        onChangeWeatherMode={setWeatherMode}
        onOpenConfigHelp={() => setConfigModalOpen(true)}
      />

      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <AmapSandbox
          schedule={schedule}
          health={health}
          selectedHour={selectedHour}
          isPlaying={isPlaying}
          showCompetitors={showCompetitors}
          showTraffic={showTraffic}
          viewMode={viewMode}
          routeStrategy={routeStrategy}
          activeSlotId={activeSlotId}
          drawerOpen={drawerOpen}
          insightsBySpotId={insightsBySpotId}
          flyTarget={flyTarget}
          onChangeHour={setSelectedHour}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onToggleCompetitors={() => setShowCompetitors((v) => !v)}
          onToggleTraffic={() => setShowTraffic((v) => !v)}
          onChangeViewMode={setViewMode}
          onChangeRouteStrategy={setRouteStrategy}
          onToggleDrawer={() => setDrawerOpen((v) => !v)}
          onSelectSlot={handleFocusSlot}
          onOpenPersonalMap={handleOpenPersonalMap}
          onExportMarkdown={handleExportMarkdown}
          onOpenConfigHelp={() => setConfigModalOpen(true)}
        />

        <AnimatePresence initial={false}>
          {drawerOpen && (
            <motion.div
              key="right-drawer-shell"
              initial={{ opacity: 0, width: 0 }}
              animate={{ opacity: 1, width: 'auto' }}
              exit={{ opacity: 0, width: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="h-full shrink-0 overflow-hidden w-full lg:w-auto"
            >
              <RightDrawer
                activeTab={activeTab}
                onChangeTab={setActiveTab}
                schedule={schedule}
                activeProfile={activeProfile}
                roiParams={roiParams}
                activeSlotId={activeSlotId}
                pinnedStops={pinnedStops}
                insightsBySpotId={insightsBySpotId}
                loadingInsightSpotId={loadingInsightSpotId}
                chatMessages={chatMessages}
                copilotLoading={copilotLoading}
                telemetryLog={telemetryLog}
                onFocusSlot={handleFocusSlot}
                onPinStop={(slotId, spotId) => setPinnedStops((prev) => ({ ...prev, [slotId]: spotId }))}
                onResetPin={(slotId) =>
                  setPinnedStops((prev) => {
                    const next = { ...prev };
                    delete next[slotId];
                    return next;
                  })
                }
                onChangeRoi={setRoiParams}
                onFetchInsight={handleFetchInsight}
                onOpenCustomBusiness={() => setCustomModalOpen(true)}
                onSendCopilot={handleSendCopilot}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <CustomBusinessModal
        open={customModalOpen}
        city={city}
        initialProfile={customProfile}
        onClose={() => setCustomModalOpen(false)}
        onAnalyzed={handleCustomAnalyzed}
      />

      <PersonalMapModal
        open={personalMapOpen}
        loading={personalMapLoading}
        result={personalMapResult}
        onClose={() => setPersonalMapOpen(false)}
      />

      <dialog
        ref={configDialogRef}
        aria-labelledby="config-dialog-title"
        onClose={() => setConfigModalOpen(false)}
      >
        <div className="surface-modal rounded-2xl overflow-hidden text-slate-100">
          <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/[0.07] bg-white/[0.015]">
            <div>
              <h1 id="config-dialog-title" className="text-[15px] font-semibold text-slate-50 flex items-center gap-2 tracking-tight">
                <span className="w-6 h-6 rounded-md bg-emerald-500/14 border border-emerald-400/30 flex items-center justify-center shrink-0">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-300" />
                </span>
                <span>实时能力接入状态</span>
              </h1>
              <p className="text-[12px] text-slate-400 mt-1">
                环境变量仅在服务端读取，不会下发或暴露密钥明文
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfigModalOpen(false)}
              aria-label="关闭窗口"
              className="p-1.5 rounded-lg hover:bg-white/[0.07] text-slate-400 hover:text-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 space-y-2.5 text-[12px]">
            {[
              { name: 'AMAP_WEB_SERVICE_KEY', desc: '高德 Web 服务 API / v5 路况 / MCP 2.0 / 千舆 MCP', ok: Boolean(health?.amapWebService) },
              { name: 'NEXT_PUBLIC_AMAP_JS_KEY', desc: '高德 JS API 2.0 3D 建筑地图与路况图层', ok: Boolean(health?.amapJsKey) },
              { name: 'AMAP_JS_SECURITY_CODE', desc: '高德 JS API 安全密钥（服务端安全反代注入）', ok: Boolean(health?.amapJsSecurity) },
              { name: 'LLM_API_KEY', desc: `DeepSeek AI 调度官与业态分析（${health?.llmModel ?? 'deepseek-chat'}）`, ok: Boolean(health?.llmCopilot) },
            ].map((item) => (
              <div
                key={item.name}
                className="flex items-center justify-between gap-3 bg-[#090d14] rounded-xl px-3.5 py-2.5 border border-white/[0.07]"
              >
                <div className="min-w-0">
                  <div className="font-mono-num font-medium text-slate-100">{item.name}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{item.desc}</div>
                </div>
                {item.ok ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 font-medium shrink-0 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-400/25">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 已接入
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium shrink-0 px-2 py-0.5 rounded-md bg-amber-500/12 border border-amber-400/25">
                    <XCircle className="w-3.5 h-3.5" /> 待填写
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </dialog>
      </div>
    </MotionConfig>
  );
}
