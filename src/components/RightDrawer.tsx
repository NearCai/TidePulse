'use client';

import { FormEvent, useState } from 'react';
import {
  MapPin,
  Bot,
  FileSearch,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Send,
  ShieldCheck,
  Navigation,
  Pin,
  RotateCcw,
  Activity,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { BUSINESS_PROFILES, VENUE_TYPE_LABEL } from '@/data/presets';
import {
  ApiTelemetryItem,
  BusinessType,
  QianyuInsightResult,
  RoiParams,
  ScheduleResponse,
  TimeSlotId,
} from '@/types/popup';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  commandsCount?: number;
  mode?: 'live_llm' | 'rule_fallback';
  followUps?: string[];
}

interface RightDrawerProps {
  activeTab: 'plan' | 'copilot' | 'evidence';
  onChangeTab: (tab: 'plan' | 'copilot' | 'evidence') => void;
  schedule: ScheduleResponse | null;
  businessType: BusinessType;
  roiParams: RoiParams;
  activeSlotId: TimeSlotId | null;
  pinnedStops: Partial<Record<TimeSlotId, string>>;
  insightsBySpotId: Record<string, QianyuInsightResult>;
  loadingInsightSpotId: string | null;
  chatMessages: ChatMessage[];
  copilotLoading: boolean;
  telemetryLog: ApiTelemetryItem[];
  onFocusSlot: (slotId: TimeSlotId) => void;
  onPinStop: (slotId: TimeSlotId, spotId: string) => void;
  onResetPin: (slotId: TimeSlotId) => void;
  onChangeRoi: (next: RoiParams) => void;
  onFetchInsight: (spotId: string) => void;
  onSendCopilot: (message: string) => void;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  live: { label: 'LIVE', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  cached: { label: 'CACHE', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
  fallback: { label: 'FALLBACK', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  preset: { label: 'PRESET', cls: 'bg-slate-600/30 text-slate-300 border-slate-500/40' },
};

const QUICK_PROMPTS = [
  '如果下午突发暴雨怎么切室内 Plan B？',
  '把晚间点位换成竞品更少的蓝海点',
  '对比今天三段备货分配与净利',
  '切换到成都看看公园城市路线',
];

export function RightDrawer({
  activeTab,
  onChangeTab,
  schedule,
  businessType,
  roiParams,
  activeSlotId,
  pinnedStops,
  insightsBySpotId,
  loadingInsightSpotId,
  chatMessages,
  copilotLoading,
  telemetryLog,
  onFocusSlot,
  onPinStop,
  onResetPin,
  onChangeRoi,
  onFetchInsight,
  onSendCopilot,
}: RightDrawerProps) {
  const [roiOpen, setRoiOpen] = useState(true);
  const [draftMsg, setDraftMsg] = useState('');
  const profile = BUSINESS_PROFILES[businessType];

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    const text = draftMsg.trim();
    if (!text || copilotLoading) return;
    onSendCopilot(text);
    setDraftMsg('');
  };

  return (
    <aside className="glass-panel w-full lg:w-[430px] xl:w-[460px] h-full flex flex-col border-l border-slate-700/50 overflow-hidden shrink-0">
      {/* Tabs */}
      <nav aria-label="指挥面板视图" className="grid grid-cols-3 border-b border-slate-700/60 bg-slate-950/50">
        {[
          { id: 'plan' as const, label: '三段追流', icon: <MapPin className="w-3.5 h-3.5" /> },
          { id: 'copilot' as const, label: 'AI 调度官', icon: <Bot className="w-3.5 h-3.5" /> },
          { id: 'evidence' as const, label: '证据 & 监控', icon: <FileSearch className="w-3.5 h-3.5" /> },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 py-3 text-xs font-semibold border-b-2 transition cursor-pointer ${
                active
                  ? 'border-cyan-400 text-cyan-300 bg-cyan-500/10'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* TAB 1: PLAN & ROI */}
        {activeTab === 'plan' && schedule && (
          <>
            {schedule.stops.map((st) => {
              const isFocused = activeSlotId === st.slotId;
              const isPinned = Boolean(pinnedStops[st.slotId]);
              const insight = insightsBySpotId[st.spot.id];
              const isLoadingInsight = loadingInsightSpotId === st.spot.id;

              return (
                <div
                  key={st.slotId}
                  onClick={() => onFocusSlot(st.slotId)}
                  className={`glass-card rounded-xl p-3.5 transition cursor-pointer border ${
                    isFocused
                      ? 'border-cyan-400/70 shadow-lg shadow-cyan-500/10'
                      : 'border-slate-700/60 hover:border-slate-500/70'
                  }`}
                >
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded text-slate-950"
                          style={{ backgroundColor: st.color }}
                        >
                          {st.slotLabel}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">{st.timeRange}</span>
                        {st.spot.indoorCapable && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            <ShieldCheck className="w-3 h-3" /> 室内避雨
                          </span>
                        )}
                        {isPinned && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            <Pin className="w-2.5 h-2.5" /> 已锁定
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-white mt-1.5 truncate">
                        {st.spot.name}
                      </h3>
                      <p className="text-[11px] text-slate-400 truncate">
                        {st.spot.district} · {VENUE_TYPE_LABEL[st.spot.venueType]} · {st.spot.audienceLabel}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-lg font-extrabold text-white leading-none tabular-nums">
                        {st.score.totalScore}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">综合分</div>
                    </div>
                  </div>

                  {/* Metrics Grid */}
                  <div className="grid grid-cols-4 gap-1.5 mt-3 text-center">
                    <div className="rounded-lg bg-slate-900/70 py-1.5 px-1">
                      <div className="text-[10px] text-slate-400">潮汐分</div>
                      <div className="text-xs font-bold text-amber-300 tabular-nums">
                        {st.score.tidalScore}/45
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/70 py-1.5 px-1">
                      <div className="text-[10px] text-slate-400">500m竞品</div>
                      <div className="text-xs font-bold text-rose-300 tabular-nums">
                        {st.spot.competitorCount} 家
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/70 py-1.5 px-1">
                      <div className="text-[10px] text-slate-400">建议备货</div>
                      <div className="text-xs font-bold text-cyan-300 tabular-nums">
                        {st.financials.recommendedStock}{profile.stockUnit}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/70 py-1.5 px-1">
                      <div className="text-[10px] text-slate-400">预估净利</div>
                      <div className="text-xs font-bold text-emerald-400 tabular-nums">
                        ¥{st.financials.netProfit}
                      </div>
                    </div>
                  </div>

                  {st.transferFromPrevMin > 0 && (
                    <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-300">
                      <Navigation className="w-3 h-3 text-cyan-400" />
                      <span>
                        距上一段转场 <strong className="text-white">{st.transferFromPrevKm} km</strong> / 约{' '}
                        <strong className="text-white">{st.transferFromPrevMin} 分钟</strong>（油电 ¥{st.financials.transferCost}）
                      </span>
                      <span className={`ml-auto text-[9px] px-1 rounded border ${STATUS_BADGE[st.routeSource === 'live' ? 'live' : 'preset'].cls}`}>
                        {st.routeSource === 'live' ? '真实路网' : '估算'}
                      </span>
                    </div>
                  )}

                  {st.planBNote && (
                    <p className="mt-2 text-[11px] leading-relaxed text-emerald-200 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-2.5 py-1.5">
                      {st.planBNote}
                    </p>
                  )}

                  {/* Actions Row: Swap Alternative + Qianyu Insight */}
                  <div
                    className="mt-2.5 pt-2.5 border-t border-slate-700/50 flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <select
                      aria-label={`替换${st.slotLabel}点位`}
                      value={st.spot.id}
                      onChange={(e) => onPinStop(st.slotId, e.target.value)}
                      className="flex-1 min-w-0 bg-slate-900/90 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                    >
                      <option value={st.spot.id}>当前：{st.spot.name}</option>
                      {st.alternatives.map((alt) => (
                        <option key={alt.spot.id} value={alt.spot.id}>
                          备选：{alt.spot.name}（{alt.score.totalScore}分{alt.spot.indoorCapable ? '·室内' : ''}）
                        </option>
                      ))}
                    </select>

                    {isPinned && (
                      <button
                        type="button"
                        onClick={() => onResetPin(st.slotId)}
                        title="恢复自动最优"
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onFetchInsight(st.spot.id)}
                      disabled={isLoadingInsight}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-200 text-[11px] font-medium shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isLoadingInsight ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>千舆洞察</span>
                    </button>
                  </div>

                  {/* Qianyu Insight Inline Card */}
                  {insight && (
                    <div className="mt-2.5 rounded-lg bg-purple-950/35 border border-purple-500/35 p-2.5 text-[11px] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-purple-200">
                          千舆深度画像 · 峰值 {insight.peakHours}
                        </span>
                        <span className={`text-[9px] px-1 rounded border ${STATUS_BADGE[insight.source === 'qianyu_live' ? 'live' : insight.source === 'cached' ? 'cached' : 'fallback'].cls}`}>
                          {insight.source === 'qianyu_live' ? '千舆实时' : insight.source === 'cached' ? '缓存' : '空间模型'}
                        </span>
                      </div>
                      <p className="text-slate-300">停留均值：{insight.dwellMinutes} 分钟 ｜ {insight.crowdPortrait}</p>
                      <p className="text-purple-100 leading-relaxed">{insight.conversionTip}</p>
                    </div>
                  )}
                </div>
              );
            })}

            {/* ROI & Stock Simulator */}
            <div className="glass-card rounded-xl border border-slate-700/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setRoiOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800/40 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                  <span>ROI & 备货模拟器（实时精算）</span>
                </span>
                {roiOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>

              {roiOpen && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-slate-700/50 text-xs">
                  <label className="block">
                    <div className="flex justify-between mb-1">
                      <span className="text-slate-400">客单价</span>
                      <span className="font-bold text-white tabular-nums">¥{roiParams.avgTicket}</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={200}
                      step={2}
                      value={roiParams.avgTicket}
                      onChange={(e) => onChangeRoi({ ...roiParams, avgTicket: Number(e.target.value) })}
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between mb-1">
                      <span className="text-slate-400">毛利率</span>
                      <span className="font-bold text-white tabular-nums">{Math.round(roiParams.grossMargin * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={0.85}
                      step={0.01}
                      value={roiParams.grossMargin}
                      onChange={(e) => onChangeRoi({ ...roiParams, grossMargin: Number(e.target.value) })}
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between mb-1">
                      <span className="text-slate-400">单日最大备货上限</span>
                      <span className="font-bold text-cyan-300 tabular-nums">
                        {roiParams.maxDailyStock} {profile.stockUnit}（当前分配 {schedule.kpis.totalStock}）
                      </span>
                    </div>
                    <input
                      type="range"
                      min={40}
                      max={600}
                      step={10}
                      value={roiParams.maxDailyStock}
                      onChange={(e) => onChangeRoi({ ...roiParams, maxDailyStock: Number(e.target.value) })}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between mb-1">
                      <span className="text-slate-400">日固定成本（场地+人工+电）</span>
                      <span className="font-bold text-white tabular-nums">¥{roiParams.fixedDailyCost}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={4000}
                      step={50}
                      value={roiParams.fixedDailyCost}
                      onChange={(e) => onChangeRoi({ ...roiParams, fixedDailyCost: Number(e.target.value) })}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </label>
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB 2: AI COPILOT */}
        {activeTab === 'copilot' && (
          <div className="flex flex-col h-full min-h-[420px]">
            <div className="flex flex-wrap gap-1.5 mb-3">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => onSendCopilot(qp)}
                  disabled={copilotLoading}
                  className="text-[11px] px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-cyan-500/20 border border-slate-700 hover:border-cyan-500/50 text-slate-200 transition cursor-pointer"
                >
                  {qp}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-50 ml-8'
                      : 'glass-card border border-slate-700/60 text-slate-100 mr-4'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-semibold text-slate-400">
                      {msg.role === 'user' ? '主理人' : 'AI 空间调度官'}
                    </span>
                    {msg.role === 'assistant' && msg.commandsCount ? (
                      <span className="text-[10px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/35 px-1.5 rounded">
                        已联动地图 {msg.commandsCount} 次
                      </span>
                    ) : null}
                  </div>
                  <div>{msg.content}</div>
                  {msg.followUps && msg.followUps.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t border-slate-700/40">
                      {msg.followUps.map((fu) => (
                        <button
                          key={fu}
                          type="button"
                          onClick={() => onSendCopilot(fu)}
                          className="text-[10px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer"
                        >
                          {fu}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {copilotLoading && (
                <div className="glass-card border border-slate-700/60 rounded-xl px-3 py-2.5 text-xs text-cyan-300 flex items-center gap-2 mr-8">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>正在解析空间意图并生成地图指令...</span>
                </div>
              )}
            </div>

            <form onSubmit={handleSend} className="mt-3 flex items-center gap-2">
              <input
                type="text"
                value={draftMsg}
                onChange={(e) => setDraftMsg(e.target.value)}
                placeholder="输入指令操控地图，如：把晚间换成竞品更少的..."
                aria-label="向 AI 调度官发送指令"
                className="flex-1 bg-slate-900/90 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
              />
              <button
                type="submit"
                disabled={copilotLoading || !draftMsg.trim()}
                aria-label="发送指令"
                className="p-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* TAB 3: EVIDENCE CHAIN & TELEMETRY */}
        {activeTab === 'evidence' && schedule && (
          <div className="space-y-3">
            {/* Layer 1: Data */}
            <div className="glass-card rounded-xl p-3 border border-slate-700/60">
              <h4 className="text-xs font-bold text-cyan-300 mb-2">1️⃣ 数据层（Data Layer）</h4>
              <div className="space-y-1.5">
                {schedule.evidence.dataLayer.map((item) => {
                  const badge = STATUS_BADGE[item.source] || STATUS_BADGE.preset;
                  return (
                    <div key={item.label} className="flex items-start justify-between gap-2 text-[11px] bg-slate-900/60 rounded-lg px-2.5 py-1.5">
                      <div>
                        <div className="text-slate-400">{item.label}</div>
                        <div className="text-slate-100 mt-0.5">{item.value}</div>
                      </div>
                      <span className={`text-[9px] px-1.5 py-0.5 rounded border shrink-0 ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Layer 2: Compute */}
            <div className="glass-card rounded-xl p-3 border border-slate-700/60">
              <h4 className="text-xs font-bold text-amber-300 mb-2">2️⃣ 计算层（确定性空间算子）</h4>
              <div className="space-y-2">
                {schedule.evidence.computeLayer.map((item) => (
                  <div key={item.slotId} className="text-[11px] bg-slate-900/60 rounded-lg p-2.5 space-y-1">
                    <div className="font-semibold text-white">{item.slotLabel}</div>
                    <div className="text-slate-400 font-mono text-[10px]">{item.formula}</div>
                    <div className="text-cyan-200 font-mono text-[10px]">代入：{item.inputs}</div>
                    <div className="text-emerald-300 font-semibold">{item.result}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Layer 3: Business */}
            <div className="glass-card rounded-xl p-3 border border-slate-700/60">
              <h4 className="text-xs font-bold text-emerald-300 mb-2">3️⃣ 业务层（可执行建议）</h4>
              <ul className="space-y-1.5 text-[11px] text-slate-200 leading-relaxed list-disc pl-4">
                {schedule.evidence.businessLayer.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>

            {/* Live API Telemetry Monitor */}
            <div className="glass-card rounded-xl p-3 border border-slate-700/60">
              <div className="flex items-center gap-1.5 mb-2">
                <Activity className="w-3.5 h-3.5 text-purple-400" />
                <h4 className="text-xs font-bold text-purple-200">高德能力实时调用监控（Telemetry）</h4>
              </div>
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {telemetryLog.map((t) => {
                  const badge = STATUS_BADGE[t.status] || STATUS_BADGE.fallback;
                  return (
                    <div key={t.id} className="flex items-center justify-between gap-2 text-[10px] bg-slate-900/70 rounded-lg px-2 py-1.5">
                      <div className="min-w-0">
                        <div className="text-slate-200 font-medium truncate">{t.label}</div>
                        <div className="text-slate-400 truncate">{t.detail}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-slate-500 tabular-nums">{t.latencyMs}ms</span>
                        <span className={`px-1.5 py-0.5 rounded border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
