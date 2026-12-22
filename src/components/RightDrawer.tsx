'use client';

import { FormEvent, Fragment, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  MapPin,
  Bot,
  FileSearch,
  ChevronDown,
  Sparkles,
  Send,
  ShieldCheck,
  Navigation,
  Pin,
  RotateCcw,
  Activity,
  Loader2,
  SlidersHorizontal,
  Radar,
  TrafficCone,
  CheckCircle2,
  Wand2,
} from 'lucide-react';
import {
  BorderTrail,
  SlidingNumber,
  SpotlightCard,
  SpringPill,
  TextShimmer,
} from '@/components/motion/Primitives';
import { VENUE_TYPE_LABEL } from '@/data/presets';
import {
  ApiTelemetryItem,
  BusinessProfile,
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
  activeProfile: BusinessProfile;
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
  onFetchInsight: (spotId: string, includeIsochrone?: boolean) => void;
  onOpenCustomBusiness: () => void;
  onSendCopilot: (message: string) => void;
}

const STATUS_BADGE: Record<string, { label: string; dot: string; cls: string }> = {
  live: {
    label: 'LIVE',
    dot: 'bg-emerald-400',
    cls: 'bg-emerald-500/12 text-emerald-300 border-emerald-400/25',
  },
  cached: {
    label: 'CACHE',
    dot: 'bg-sky-400',
    cls: 'bg-sky-500/12 text-sky-300 border-sky-400/25',
  },
  fallback: {
    label: 'FALLBACK',
    dot: 'bg-amber-400',
    cls: 'bg-amber-500/12 text-amber-200 border-amber-400/25',
  },
  preset: {
    label: 'PRESET',
    dot: 'bg-slate-400',
    cls: 'bg-white/[0.04] text-slate-300 border-white/[0.1]',
  },
};

const QUICK_PROMPTS = [
  '周末节假日出摊路线怎么调整？',
  '如果下午突发暴雨怎么切室内 Plan B？',
  '开启实时路况并切换为少红绿灯路线',
  '绘制早高峰 15 分钟步行等时圈',
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function ScoreRing({ score, color }: { score: number; color: string }) {
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, score));
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
      <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3.2" />
        <motion.circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ type: 'spring', stiffness: 110, damping: 22 }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <SlidingNumber
          value={Math.round(score)}
          useGrouping={false}
          className="text-[12px] font-semibold text-slate-50"
        />
      </div>
    </div>
  );
}

export function RightDrawer({
  activeTab,
  onChangeTab,
  schedule,
  activeProfile,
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
  onOpenCustomBusiness,
  onSendCopilot,
}: RightDrawerProps) {
  const [draftMsg, setDraftMsg] = useState('');
  const [roiOpen, setRoiOpen] = useState(true);
  const [computeOpen, setComputeOpen] = useState(true);
  const profile = activeProfile;

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    const text = draftMsg.trim();
    if (!text || copilotLoading) return;
    onSendCopilot(text);
    setDraftMsg('');
  };

  return (
    <aside className="drawer-container drawer-surface w-full lg:w-[420px] xl:w-[448px] h-full flex flex-col border-l overflow-hidden shrink-0">
      {/* Recessed Segmented Tab Switcher with SpringPill */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-white/[0.06]">
        <nav aria-label="指挥面板视图" className="segment-well grid grid-cols-3 gap-0.5 p-0.5 rounded-xl">
          {[
            { id: 'plan' as const, label: '三段追流', icon: <MapPin className="w-3.5 h-3.5" /> },
            { id: 'copilot' as const, label: 'AI 调度官', icon: <Bot className="w-3.5 h-3.5" /> },
            { id: 'evidence' as const, label: '证据监控', icon: <FileSearch className="w-3.5 h-3.5" /> },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`relative flex items-center justify-center gap-1.5 py-1.5 rounded-[9px] text-[12px] font-medium cursor-pointer ${
                  active ? 'text-slate-50 font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <SpringPill
                    layoutId="drawer-tab-pill"
                    className="bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  {tab.icon}
                  <span>{tab.label}</span>
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Scrollable Body with AnimatePresence tab transitions */}
      <div className="flex-1 scroll-region p-3.5">
        <AnimatePresence mode="wait">
          {/* TAB 1: PLAN & ROI */}
          {activeTab === 'plan' && schedule && (
            <motion.div
              key="tab-plan"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-2.5"
            >
              {/* Day-type Summary or AI Custom Business Strategy Card */}
              {schedule.activeProfile.aiStrategyAdvice ? (
                <SpotlightCard
                  spotlightColor="rgba(167, 139, 250, 0.14)"
                  borderGlowColor="rgba(167, 139, 250, 0.45)"
                  className="surface-card rounded-xl p-3.5 border-violet-400/28 bg-[#141625] text-[12px]"
                >
                  <BorderTrail color="#a78bfa" size={72} duration={6.2} radius={12} />
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-violet-200">
                        <Wand2 className="w-3.5 h-3.5 text-violet-300" />
                        <span>{schedule.activeProfile.label}</span>
                      </span>
                      <button
                        type="button"
                        onClick={onOpenCustomBusiness}
                        className="text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer shrink-0"
                      >
                        编辑
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.05] text-amber-200 border border-white/[0.08]">
                        竞品词：{schedule.activeProfile.competitorKeyword}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.05] text-slate-300 border border-white/[0.08]">
                        {schedule.dayType === 'holiday' ? '节假日潮汐' : '工作日潮汐'}
                      </span>
                    </div>
                    {schedule.activeProfile.targetAudienceHint && (
                      <div className="text-[11px] text-slate-400">
                        目标客群：{schedule.activeProfile.targetAudienceHint}
                      </div>
                    )}
                    <p className="text-[11.5px] text-slate-200 leading-relaxed">
                      {schedule.activeProfile.aiStrategyAdvice}
                    </p>
                  </div>
                </SpotlightCard>
              ) : (
                <div className="flex items-center justify-between text-[11px] px-3 py-2 rounded-xl bg-white/[0.025] border border-white/[0.06]">
                  <span className="text-slate-400 flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        schedule.dayType === 'holiday' ? 'bg-violet-400' : 'bg-amber-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      <strong className="text-slate-200 font-medium">
                        {schedule.dayType === 'holiday' ? '周末/节假日' : '工作日通勤'}
                      </strong>
                      <span className="text-slate-600 mx-1.5">/</span>
                      <span>{schedule.activeProfile.label}</span>
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={onOpenCustomBusiness}
                    className="text-violet-300 hover:text-violet-200 cursor-pointer shrink-0 font-medium"
                  >
                    + 自定义
                  </button>
                </div>
              )}

              {/* 3-Stop Timeline with Animated Vertical Transfer Route Connectors */}
              <div>
                {schedule.stops.map((st, idx) => {
                  const isFocused = activeSlotId === st.slotId;
                  const isPinned = Boolean(pinnedStops[st.slotId]);
                  const insight = insightsBySpotId[st.spot.id];
                  const isLoadingInsight = loadingInsightSpotId === st.spot.id;

                  return (
                    <Fragment key={st.slotId}>
                      {/* Vertical Transfer Route Connector with flowing pulse dot */}
                      {idx > 0 && (
                        <div className="relative pl-6 py-2 flex items-center" aria-label="转场路线">
                          <div
                            className="absolute left-[18px] top-0 bottom-0 w-px border-l border-dashed"
                            style={{ borderColor: `${st.color}55` }}
                            aria-hidden="true"
                          />
                          <span
                            aria-hidden="true"
                            className="route-flow-dot absolute left-[16px] top-0 w-[5px] h-[5px] rounded-full"
                            style={{
                              backgroundColor: st.color,
                              boxShadow: `0 0 8px ${st.color}`,
                              animationDelay: `${idx * 0.45}s`,
                            }}
                          />
                          <div className="ml-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0a0e16] border border-white/[0.08] text-[10.5px] text-slate-300 shadow-sm flex-wrap">
                            <Navigation className="w-3 h-3 shrink-0" style={{ color: st.color }} />
                            <span className="font-mono-num text-slate-100 font-medium">
                              {st.transferFromPrevKm}km
                            </span>
                            <span className="text-slate-600">·</span>
                            <span className="font-mono-num text-slate-200">{st.transferFromPrevMin}分</span>
                            {typeof st.trafficLights === 'number' && (
                              <>
                                <span className="text-slate-600">·</span>
                                <span className="inline-flex items-center gap-0.5 text-amber-300/90 font-mono-num">
                                  <TrafficCone className="w-2.5 h-2.5" /> {st.trafficLights}灯
                                </span>
                              </>
                            )}
                            {typeof st.tolls === 'number' && st.tolls > 0 && (
                              <span className="text-slate-400 font-mono-num">¥{st.tolls}</span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] border ${
                                STATUS_BADGE[st.routeSource === 'live' ? 'live' : 'preset'].cls
                              }`}
                            >
                              <span
                                className={`w-1 h-1 rounded-full ${
                                  STATUS_BADGE[st.routeSource === 'live' ? 'live' : 'preset'].dot
                                }`}
                                aria-hidden="true"
                              />
                              {st.routeSource === 'live' ? 'v5' : '估算'}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Spotlight Stop Card with BorderTrail when focused */}
                      <SpotlightCard
                        spotlightColor={hexToRgba(st.color, isFocused ? 0.14 : 0.1)}
                        borderGlowColor={hexToRgba(st.color, 0.45)}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          type: 'spring',
                          stiffness: 320,
                          damping: 28,
                          delay: idx * 0.055,
                        }}
                        onClick={() => onFocusSlot(st.slotId)}
                        style={{ borderLeftWidth: '2.5px', borderLeftColor: st.color }}
                        className={`rounded-xl p-3.5 transition-[background-color,border-color,box-shadow] cursor-pointer ${
                          isFocused ? 'surface-card-active' : 'surface-card'
                        }`}
                      >
                        {isFocused && (
                          <BorderTrail color={st.color} size={68} duration={5.4} radius={12} />
                        )}

                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[5px] text-[#070a10]"
                                style={{ backgroundColor: st.color }}
                              >
                                {st.slotLabel}
                              </span>
                              <span className="text-[11px] text-slate-400 font-mono-num">{st.timeRange}</span>
                              {st.spot.indoorCapable && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-[5px] bg-emerald-500/12 text-emerald-300 border border-emerald-400/25">
                                  <ShieldCheck className="w-2.5 h-2.5" /> 避雨
                                </span>
                              )}
                              {isPinned && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-[5px] bg-amber-500/12 text-amber-200 border border-amber-400/25">
                                  <Pin className="w-2.5 h-2.5" /> 锁定
                                </span>
                              )}
                            </div>
                            <h3 className="text-[14px] font-semibold text-slate-50 mt-1.5 truncate tracking-tight">
                              {st.spot.name}
                            </h3>
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              {st.spot.district} · {VENUE_TYPE_LABEL[st.spot.venueType]} · {st.spot.audienceLabel}
                            </p>
                          </div>
                          <ScoreRing score={st.score.totalScore} color={st.color} />
                        </div>

                        {/* 4-Column Inset Metrics Grid */}
                        <div className="metrics-grid mt-3 text-center">
                          <div className="rounded-lg bg-[#090d14]/90 border border-white/[0.04] py-1.5 px-1">
                            <div className="text-[10px] text-slate-500">潮汐</div>
                            <div className="text-[12px] font-semibold text-slate-100 font-mono-num mt-0.5">
                              {st.score.tidalScore}
                            </div>
                          </div>
                          <div className="rounded-lg bg-[#090d14]/90 border border-white/[0.04] py-1.5 px-1">
                            <div className="text-[10px] text-slate-500">竞品</div>
                            <div className="text-[12px] font-semibold text-rose-300/90 font-mono-num mt-0.5">
                              {st.spot.competitorCount}家
                            </div>
                          </div>
                          <div className="rounded-lg bg-[#090d14]/90 border border-white/[0.04] py-1.5 px-1">
                            <div className="text-[10px] text-slate-500">备货</div>
                            <div className="text-[12px] font-semibold text-sky-300 mt-0.5">
                              <SlidingNumber
                                value={st.financials.recommendedStock}
                                useGrouping={false}
                                suffix={profile.stockUnit}
                              />
                            </div>
                          </div>
                          <div className="rounded-lg bg-[#090d14]/90 border border-white/[0.04] py-1.5 px-1">
                            <div className="text-[10px] text-slate-500">净利</div>
                            <div className="text-[12px] font-semibold text-emerald-400 mt-0.5">
                              <SlidingNumber value={st.financials.netProfit} prefix="¥" />
                            </div>
                          </div>
                        </div>

                        {st.planBNote && (
                          <p className="mt-2.5 text-[11px] leading-relaxed text-emerald-200 bg-emerald-500/10 border border-emerald-400/20 rounded-lg px-2.5 py-1.5">
                            {st.planBNote}
                          </p>
                        )}

                        {/* Actions */}
                        <div
                          className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-center gap-1.5 flex-wrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <select
                            aria-label={`替换${st.slotLabel}点位`}
                            value={st.spot.id}
                            onChange={(e) => onPinStop(st.slotId, e.target.value)}
                            className="flex-1 min-w-[130px] bg-[#090d14] border border-white/[0.09] hover:border-white/[0.16] rounded-lg px-2 py-1 text-[11px] text-slate-200 transition-colors"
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
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-300 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onFetchInsight(st.spot.id, false)}
                            disabled={isLoadingInsight}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-violet-500/16 border border-white/[0.09] hover:border-violet-400/35 text-slate-200 hover:text-violet-100 text-[11px] font-medium cursor-pointer disabled:opacity-45"
                          >
                            {isLoadingInsight ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Sparkles className="w-3 h-3 text-violet-300" />
                            )}
                            <span>画像</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onFetchInsight(st.spot.id, true)}
                            disabled={isLoadingInsight}
                            title="调用千舆 isochrone 在地图绘制 15 分钟真实步行等时圈"
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-teal-500/16 border border-white/[0.09] hover:border-teal-400/35 text-slate-200 hover:text-teal-100 text-[11px] font-medium cursor-pointer disabled:opacity-45"
                          >
                            <Radar className="w-3 h-3 text-teal-300" />
                            <span>等时圈</span>
                          </button>
                        </div>

                        {/* Qianyu Insight Result */}
                        <AnimatePresence>
                          {insight && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden"
                            >
                              <div className="mt-2.5 rounded-lg bg-[#0a0e18] border border-violet-400/22 p-2.5 text-[11px] space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-violet-200">
                                    峰值 {insight.peakHours} · 停留 {insight.dwellMinutes}分
                                  </span>
                                  <span
                                    className={`text-[9px] px-1.5 py-0.5 rounded border ${
                                      STATUS_BADGE[
                                        insight.source === 'qianyu_live'
                                          ? 'live'
                                          : insight.source === 'cached'
                                            ? 'cached'
                                            : 'fallback'
                                      ].cls
                                    }`}
                                  >
                                    {insight.source === 'qianyu_live'
                                      ? '千舆实时'
                                      : insight.source === 'cached'
                                        ? '缓存'
                                        : '空间模型'}
                                  </span>
                                </div>
                                {insight.visitCount && (
                                  <div className="text-emerald-300 font-medium font-mono-num">
                                    千舆 T-3 去重到访：约 {insight.visitCount.toLocaleString()} 人
                                  </div>
                                )}
                                {insight.profileTags && insight.profileTags.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {insight.profileTags.map((tag) => (
                                      <span
                                        key={tag}
                                        className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-violet-200"
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <p className="text-slate-300 leading-relaxed">{insight.conversionTip}</p>
                                {insight.isochronePolygon && (
                                  <div className="text-[10px] text-teal-300 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" /> 已叠加 15 分钟步行等时圈（{insight.isochronePolygon.length} 顶点）
                                  </div>
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </SpotlightCard>
                    </Fragment>
                  );
                })}
              </div>

              {/* Smooth Animated Accordion for ROI & Stock Simulator */}
              <div className="surface-card rounded-xl overflow-hidden mt-3">
                <button
                  type="button"
                  aria-expanded={roiOpen}
                  onClick={() => setRoiOpen((v) => !v)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-[12px] font-medium text-slate-100 hover:bg-white/[0.03] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                    <span>ROI 与备货精算</span>
                  </span>
                  <motion.span
                    animate={{ rotate: roiOpen ? 180 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="text-slate-500"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </motion.span>
                </button>
                <AnimatePresence initial={false}>
                  {roiOpen && (
                    <motion.div
                      key="roi-body"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-3.5 pb-3.5 pt-2.5 space-y-3 border-t border-white/[0.06] text-[12px]">
                        <label className="block">
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-400">客单价</span>
                            <SlidingNumber value={roiParams.avgTicket} prefix="¥" className="font-semibold text-slate-100" />
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={200}
                            step={2}
                            value={roiParams.avgTicket}
                            onChange={(e) => onChangeRoi({ ...roiParams, avgTicket: Number(e.target.value) })}
                            className="obsidian-range"
                          />
                        </label>

                        <label className="block">
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-400">毛利率</span>
                            <SlidingNumber
                              value={Math.round(roiParams.grossMargin * 100)}
                              useGrouping={false}
                              suffix="%"
                              className="font-semibold text-slate-100"
                            />
                          </div>
                          <input
                            type="range"
                            min={0.3}
                            max={0.85}
                            step={0.01}
                            value={roiParams.grossMargin}
                            onChange={(e) => onChangeRoi({ ...roiParams, grossMargin: Number(e.target.value) })}
                            className="obsidian-range"
                          />
                        </label>

                        <label className="block">
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-400">单日最大备货上限</span>
                            <span className="font-semibold text-sky-300 font-mono-num flex items-baseline gap-1">
                              <SlidingNumber
                                value={roiParams.maxDailyStock}
                                useGrouping={false}
                                suffix={profile.stockUnit}
                              />
                              <span className="text-slate-500 font-normal text-[11px]">
                                / 已配 {schedule.kpis.totalStock}
                              </span>
                            </span>
                          </div>
                          <input
                            type="range"
                            min={40}
                            max={600}
                            step={10}
                            value={roiParams.maxDailyStock}
                            onChange={(e) => onChangeRoi({ ...roiParams, maxDailyStock: Number(e.target.value) })}
                            className="obsidian-range"
                          />
                        </label>

                        <label className="block">
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-400">日固定成本（场地+人工+电）</span>
                            <SlidingNumber value={roiParams.fixedDailyCost} prefix="¥" className="font-semibold text-slate-100" />
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={4000}
                            step={50}
                            value={roiParams.fixedDailyCost}
                            onChange={(e) => onChangeRoi({ ...roiParams, fixedDailyCost: Number(e.target.value) })}
                            className="obsidian-range"
                          />
                        </label>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}

          {/* TAB 2: AI COPILOT */}
          {activeTab === 'copilot' && (
            <motion.div
              key="tab-copilot"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col h-full min-h-[420px]"
            >
              <div className="flex flex-wrap gap-1.5 mb-3">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => onSendCopilot(qp)}
                    disabled={copilotLoading}
                    className="text-[11px] px-2.5 py-1 rounded-full bg-white/[0.035] hover:bg-white/[0.08] border border-white/[0.08] hover:border-sky-400/35 text-slate-300 hover:text-slate-50 cursor-pointer"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto pr-0.5">
                {chatMessages.map((msg) => (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 8, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                    className={`rounded-xl px-3.5 py-2.5 text-[12px] leading-relaxed whitespace-pre-line ${
                      msg.role === 'user'
                        ? 'bg-sky-400/12 border border-sky-400/25 text-sky-50 ml-8'
                        : 'surface-card text-slate-200 mr-2'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-slate-400">
                        {msg.role === 'assistant' && (
                          <span className="w-4 h-4 rounded bg-sky-400/15 border border-sky-400/30 inline-flex items-center justify-center">
                            <Bot className="w-2.5 h-2.5 text-sky-300" />
                          </span>
                        )}
                        <span>{msg.role === 'user' ? '主理人' : '逐潮 AI 调度官'}</span>
                      </span>
                      {msg.role === 'assistant' && msg.commandsCount ? (
                        <span className="text-[10px] text-emerald-300 bg-emerald-500/12 border border-emerald-400/25 px-1.5 py-0.5 rounded-md font-medium">
                          联动地图 {msg.commandsCount} 次
                        </span>
                      ) : null}
                    </div>
                    <div>{msg.content}</div>
                    {msg.followUps && msg.followUps.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2.5 pt-2 border-t border-white/[0.06]">
                        {msg.followUps.map((fu) => (
                          <button
                            key={fu}
                            type="button"
                            onClick={() => onSendCopilot(fu)}
                            className="text-[10.5px] px-2 py-0.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-sky-300 cursor-pointer"
                          >
                            {fu}
                          </button>
                        ))}
                      </div>
                    )}
                  </motion.div>
                ))}
                {copilotLoading && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="surface-card rounded-xl px-3.5 py-2.5 text-[12px] flex items-center gap-2 mr-8"
                  >
                    <Loader2 className="w-3.5 h-3.5 text-sky-300 animate-spin shrink-0" />
                    <TextShimmer duration={2.2}>正在调用 DeepSeek 解析空间意图...</TextShimmer>
                  </motion.div>
                )}
              </div>

              <form onSubmit={handleSend} className="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  value={draftMsg}
                  onChange={(e) => setDraftMsg(e.target.value)}
                  placeholder="输入指令操控地图，如：绘制早高峰等时圈..."
                  aria-label="向 AI 调度官发送指令"
                  className="flex-1 bg-[#090d14] border border-white/[0.1] focus:border-sky-400/50 rounded-full px-4 py-2 text-[12px] text-slate-50 placeholder:text-slate-500 transition-colors"
                />
                <button
                  type="submit"
                  disabled={copilotLoading || !draftMsg.trim()}
                  aria-label="发送指令"
                  className="w-9 h-9 rounded-full bg-slate-100 hover:bg-white disabled:opacity-35 text-[#070a10] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </motion.div>
          )}

          {/* TAB 3: EVIDENCE & TELEMETRY */}
          {activeTab === 'evidence' && schedule && (
            <motion.div
              key="tab-evidence"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-2.5"
            >
              {/* Route Quality Card */}
              <SpotlightCard
                spotlightColor="rgba(56, 189, 248, 0.12)"
                borderGlowColor="rgba(56, 189, 248, 0.4)"
                className="surface-card-active rounded-xl p-3.5"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <h4 className="text-[12px] font-semibold text-slate-100">路线合理性诊断</h4>
                  <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-300 border border-emerald-400/25 font-mono-num">
                    {schedule.routeQuality.rating} · {Math.round(schedule.routeQuality.zigzagRatio * 100)}%
                  </span>
                </div>
                <p className="text-[11.5px] text-slate-300 leading-relaxed">{schedule.routeQuality.note}</p>
              </SpotlightCard>

              {/* Layer 01: Data */}
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.04 }}
                className="surface-card rounded-xl p-3.5"
              >
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="font-mono-num text-[10px] font-semibold text-sky-300 bg-sky-400/12 border border-sky-400/25 px-1.5 py-0.5 rounded">
                    01
                  </span>
                  <h4 className="text-[12px] font-semibold text-slate-100">数据层 · Data Layer</h4>
                </div>
                <div className="space-y-1.5">
                  {schedule.evidence.dataLayer.map((item) => {
                    const badge = STATUS_BADGE[item.source] || STATUS_BADGE.preset;
                    return (
                      <div
                        key={item.label}
                        className="flex items-start justify-between gap-2 text-[11px] bg-[#090d14] border border-white/[0.04] rounded-lg px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-500">{item.label}</div>
                          <div className="text-slate-200 mt-0.5">{item.value}</div>
                        </div>
                        <span className={`inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded border shrink-0 ${badge.cls}`}>
                          <span className={`w-1 h-1 rounded-full ${badge.dot}`} aria-hidden="true" />
                          {badge.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </motion.div>

              {/* Layer 02: Compute */}
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 }}
                className="surface-card rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={computeOpen}
                  onClick={() => setComputeOpen((v) => !v)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-[12px] font-semibold text-slate-100 hover:bg-white/[0.03] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <span className="font-mono-num text-[10px] font-semibold text-amber-300 bg-amber-400/12 border border-amber-400/25 px-1.5 py-0.5 rounded">
                      02
                    </span>
                    <span>计算层 · 确定性空间算子</span>
                  </span>
                  <motion.span
                    animate={{ rotate: computeOpen ? 180 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="text-slate-500"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </motion.span>
                </button>
                <AnimatePresence initial={false}>
                  {computeOpen && (
                    <motion.div
                      key="compute-body"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-3.5 pb-3.5 space-y-2 border-t border-white/[0.05] pt-2.5">
                        {schedule.evidence.computeLayer.map((item) => (
                          <div key={item.slotId} className="text-[11px] bg-[#090d14] border border-white/[0.04] rounded-lg p-2.5 space-y-1">
                            <div className="font-medium text-slate-100">{item.slotLabel}</div>
                            <div className="text-slate-400 font-mono-num text-[10px]">{item.formula}</div>
                            <div className="text-sky-200/90 font-mono-num text-[10px]">代入：{item.inputs}</div>
                            <div className="text-emerald-300 font-medium">{item.result}</div>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>

              {/* Layer 03: Business */}
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12 }}
                className="surface-card rounded-xl p-3.5"
              >
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="font-mono-num text-[10px] font-semibold text-emerald-300 bg-emerald-400/12 border border-emerald-400/25 px-1.5 py-0.5 rounded">
                    03
                  </span>
                  <h4 className="text-[12px] font-semibold text-slate-100">业务层 · 可执行建议</h4>
                </div>
                <ul className="space-y-1.5 text-[11.5px] text-slate-300 leading-relaxed list-disc pl-4">
                  {schedule.evidence.businessLayer.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </motion.div>

              {/* Live API Telemetry Monitor */}
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.16 }}
                className="surface-card rounded-xl p-3.5"
              >
                <div className="flex items-center gap-2 mb-2.5">
                  <Activity className="w-3.5 h-3.5 text-violet-300" />
                  <h4 className="text-[12px] font-semibold text-slate-100">实时接口监控 · Telemetry</h4>
                </div>
                <div className="space-y-1 max-h-60 overflow-y-auto pr-0.5">
                  {telemetryLog.map((t) => {
                    const badge = STATUS_BADGE[t.status] || STATUS_BADGE.fallback;
                    return (
                      <motion.div
                        key={t.id}
                        initial={{ opacity: 0, x: -4 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.18 }}
                        className="flex items-center justify-between gap-2 text-[10.5px] bg-[#090d14] border border-white/[0.04] rounded-lg px-2.5 py-1.5"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${badge.dot}`} aria-hidden="true" />
                          <div className="min-w-0">
                            <div className="text-slate-200 font-medium truncate">{t.label}</div>
                            <div className="text-slate-500 truncate text-[10px]">{t.detail}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono-num">
                          <span className="text-slate-500 text-[10px]">{t.latencyMs}ms</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
}
