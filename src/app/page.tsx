'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, XCircle, X, KeyRound } from 'lucide-react';
import { AmapSandbox } from '@/components/AmapSandbox';
import { PersonalMapModal } from '@/components/PersonalMapModal';
import { ChatMessage, RightDrawer } from '@/components/RightDrawer';
import { TopBar } from '@/components/TopBar';
import { BUSINESS_PROFILES, TIME_SLOT_MAP } from '@/data/presets';
import {
  ApiTelemetryItem,
  BusinessType,
  CopilotResponse,
  HealthStatus,
  MapCommand,
  PersonalMapResult,
  QianyuInsightResult,
  RoiParams,
  ScheduleResponse,
  TimeSlotId,
  WeatherMode,
} from '@/types/popup';

function buildMarkdownReport(schedule: ScheduleResponse): string {
  const prof = BUSINESS_PROFILES[schedule.businessType];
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
          ? `- **转场路线**：距上一段 ${s.transferFromPrevKm} km，驾车约 ${s.transferFromPrevMin} 分钟（油电 ¥${s.financials.transferCost}）\n`
          : '')
    )
    .join('\n');

  return (
    `# 游击铺 PopUpPulse · 今日出摊执行单\n\n` +
    `- **城市**：${schedule.city}\n` +
    `- **业态**：${prof.label}\n` +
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
  const [weatherMode, setWeatherMode] = useState<WeatherMode>('live');
  const [roiParams, setRoiParams] = useState<RoiParams>(BUSINESS_PROFILES.coffee_truck.defaultRoi);
  const [pinnedStops, setPinnedStops] = useState<Partial<Record<TimeSlotId, string>>>({});
  const [schedule, setSchedule] = useState<ScheduleResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [health, setHealth] = useState<HealthStatus | undefined>(undefined);

  // Map & Timeline State
  const [selectedHour, setSelectedHour] = useState(9);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showCompetitors, setShowCompetitors] = useState(true);
  const [viewMode, setViewMode] = useState<'2D' | '3D'>('3D');
  const [activeSlotId, setActiveSlotId] = useState<TimeSlotId | null>('morning');
  const [flyTarget, setFlyTarget] = useState<{ lng: number; lat: number; zoom?: number; seq: number } | null>(null);

  // Drawer State
  const [activeTab, setActiveTab] = useState<'plan' | 'copilot' | 'evidence'>('plan');
  const [insightsBySpotId, setInsightsBySpotId] = useState<Record<string, QianyuInsightResult>>({});
  const [loadingInsightSpotId, setLoadingInsightSpotId] = useState<string | null>(null);
  const [telemetryLog, setTelemetryLog] = useState<ApiTelemetryItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        '你好！我是「游击铺」AI 空间调度官。我可以帮你实时切换城市、模拟暴雨 Plan B、替换竞品更少的蓝海点位，并直接驱动左侧高德 3D 地图聚焦与图层切换。',
    },
  ]);
  const [copilotLoading, setCopilotLoading] = useState(false);

  // Modals
  const [personalMapOpen, setPersonalMapOpen] = useState(false);
  const [personalMapLoading, setPersonalMapLoading] = useState(false);
  const [personalMapResult, setPersonalMapResult] = useState<PersonalMapResult | null>(null);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const configDialogRef = useRef<HTMLDialogElement>(null);

  const appendTelemetry = useCallback((items: ApiTelemetryItem[]) => {
    setTelemetryLog((prev) => [...items, ...prev].slice(0, 40));
  }, []);

  // Load Health
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: HealthStatus) => setHealth(data))
      .catch(() => {});
  }, []);

  // Sync Config Dialog
  useEffect(() => {
    const dialog = configDialogRef.current;
    if (!dialog) return;
    if (configModalOpen && !dialog.open) dialog.showModal();
    else if (!configModalOpen && dialog.open) dialog.close();
  }, [configModalOpen]);

  // Fetch Schedule
  const fetchSchedule = useCallback(
    async (opts: {
      city: string;
      businessType: BusinessType;
      weatherMode: WeatherMode;
      roiParams: RoiParams;
      pinnedStops: Partial<Record<TimeSlotId, string>>;
    }) => {
      setLoading(true);
      try {
        const res = await fetch('/api/schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(opts),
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

  // Debounced auto-refresh on core parameter changes
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSchedule({ city, businessType, weatherMode, roiParams, pinnedStops });
    }, 180);
    return () => clearTimeout(timer);
  }, [city, businessType, weatherMode, roiParams, pinnedStops, fetchSchedule]);

  // 24h Tidal Animation Timer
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

  const handleSelectBusiness = (bt: BusinessType) => {
    setBusinessType(bt);
    setRoiParams(BUSINESS_PROFILES[bt].defaultRoi);
    setPinnedStops({});
  };

  const handleFocusSlot = (slotId: TimeSlotId) => {
    setActiveSlotId(slotId);
    setSelectedHour(TIME_SLOT_MAP[slotId].defaultHour);
    const stop = schedule?.stops.find((s) => s.slotId === slotId);
    if (stop) {
      setFlyTarget({ lng: stop.spot.lng, lat: stop.spot.lat, zoom: 14.6, seq: Date.now() });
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
          orgName: `游击铺 · ${schedule.city}${BUSINESS_PROFILES[schedule.businessType].shortLabel}路线`,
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
    a.download = `游击铺_${schedule.city}_出摊执行单.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFetchInsight = async (spotId: string) => {
    const spot = schedule?.allCandidates.find((c) => c.id === spotId);
    if (!spot) return;
    setLoadingInsightSpotId(spotId);
    try {
      const res = await fetch('/api/qianyu-insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spot, businessType }),
      });
      const data = (await res.json()) as QianyuInsightResult;
      setInsightsBySpotId((prev) => ({ ...prev, [spotId]: data }));
      appendTelemetry([data.telemetry]);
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
          setFlyTarget({ lng: cmd.lng, lat: cmd.lat, zoom: cmd.zoom ?? 14.8, seq: Date.now() + Math.random() });
          break;
        case 'set_weather':
          setWeatherMode(cmd.weatherMode);
          break;
        case 'set_city':
          handleSelectCity(cmd.city);
          break;
        case 'set_business':
          handleSelectBusiness(cmd.businessType);
          break;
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
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#090E1A]">
      <TopBar
        city={city}
        businessType={businessType}
        weatherMode={weatherMode}
        weather={schedule?.weather}
        health={health}
        loading={loading}
        onSelectCity={handleSelectCity}
        onSelectBusiness={handleSelectBusiness}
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
          viewMode={viewMode}
          activeSlotId={activeSlotId}
          flyTarget={flyTarget}
          onChangeHour={setSelectedHour}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onToggleCompetitors={() => setShowCompetitors((v) => !v)}
          onChangeViewMode={setViewMode}
          onSelectSlot={handleFocusSlot}
          onOpenPersonalMap={handleOpenPersonalMap}
          onExportMarkdown={handleExportMarkdown}
          onOpenConfigHelp={() => setConfigModalOpen(true)}
        />

        <RightDrawer
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          schedule={schedule}
          businessType={businessType}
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
          onSendCopilot={handleSendCopilot}
        />
      </main>

      <PersonalMapModal
        open={personalMapOpen}
        loading={personalMapLoading}
        result={personalMapResult}
        onClose={() => setPersonalMapOpen(false)}
      />

      {/* Config Status Dialog */}
      <dialog
        ref={configDialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby="config-dialog-title"
        onClose={() => setConfigModalOpen(false)}
      >
        <div className="glass-panel rounded-2xl border border-slate-600/70 shadow-2xl overflow-hidden text-slate-100">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700/60 bg-slate-900/60">
            <h1 id="config-dialog-title" className="text-base font-bold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>实时能力接入状态（.env.local）</span>
            </h1>
            <button
              type="button"
              onClick={() => setConfigModalOpen(false)}
              aria-label="关闭窗口"
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 space-y-3 text-xs">
            {[
              { name: 'AMAP_WEB_SERVICE_KEY', desc: '高德 Web API / MCP 2.0 / 千舆 MCP（服务端）', ok: Boolean(health?.amapWebService) },
              { name: 'NEXT_PUBLIC_AMAP_JS_KEY', desc: '高德 JS API 2.0 3D 建筑底图（浏览器端）', ok: Boolean(health?.amapJsKey) },
              { name: 'AMAP_JS_SECURITY_CODE', desc: '高德 JS API 安全密钥（仅服务端反代注入）', ok: Boolean(health?.amapJsSecurity) },
              { name: 'LLM_API_KEY', desc: `DeepSeek AI 调度官（${health?.llmModel ?? 'deepseek-chat'}）`, ok: Boolean(health?.llmCopilot) },
            ].map((item) => (
              <div key={item.name} className="flex items-center justify-between gap-2 bg-slate-900/75 rounded-lg px-3 py-2.5 border border-slate-700/60">
                <div>
                  <div className="font-mono font-semibold text-white">{item.name}</div>
                  <div className="text-slate-400 mt-0.5">{item.desc}</div>
                </div>
                {item.ok ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold shrink-0">
                    <CheckCircle2 className="w-4 h-4" /> 已接入
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-400 font-semibold shrink-0">
                    <XCircle className="w-4 h-4" /> 待填写
                  </span>
                )}
              </div>
            ))}
            <p className="text-slate-400 leading-relaxed pt-1">
              请在项目根目录的 <code className="text-cyan-300">.env.local</code> 中填入对应 Key，保存后重启 <code className="text-cyan-300">npm run dev</code> 即可自动切换为全量实时模式。该文件已被 <code className="text-slate-300">.gitignore</code> 忽略，绝不会提交至代码仓库。
            </p>
          </div>
        </div>
      </dialog>
    </div>
  );
}
