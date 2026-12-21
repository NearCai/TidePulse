'use client';

import { FormEvent, useState } from 'react';
import {
  CloudRain,
  Coffee,
  Car,
  Sparkles,
  UtensilsCrossed,
  Search,
  Sun,
  Loader2,
  Waves,
  Settings2,
  Wand2,
} from 'lucide-react';
import { BUSINESS_PROFILES, PRESET_BUSINESS_KEYS, PRESET_CITY_LIST } from '@/data/presets';
import {
  BusinessProfile,
  BusinessType,
  DayType,
  HealthStatus,
  PresetBusinessType,
  WeatherMode,
  WeatherSnapshot,
} from '@/types/popup';

interface TopBarProps {
  city: string;
  businessType: BusinessType;
  customProfile: BusinessProfile | null;
  dayType: DayType;
  weatherMode: WeatherMode;
  weather?: WeatherSnapshot;
  health?: HealthStatus;
  loading: boolean;
  onSelectCity: (city: string) => void;
  onSelectBusiness: (bt: PresetBusinessType) => void;
  onOpenCustomBusiness: () => void;
  onChangeDayType: (dt: DayType) => void;
  onChangeWeatherMode: (mode: WeatherMode) => void;
  onOpenConfigHelp: () => void;
}

const BUSINESS_ICONS: Record<PresetBusinessType, React.ReactNode> = {
  coffee_truck: <Coffee className="w-3.5 h-3.5 shrink-0" />,
  trunk_market: <Car className="w-3.5 h-3.5 shrink-0" />,
  brand_popup: <Sparkles className="w-3.5 h-3.5 shrink-0" />,
  night_food: <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />,
};

export function TopBar({
  city,
  businessType,
  customProfile,
  dayType,
  weatherMode,
  weather,
  health,
  loading,
  onSelectCity,
  onSelectBusiness,
  onOpenCustomBusiness,
  onChangeDayType,
  onChangeWeatherMode,
  onOpenConfigHelp,
}: TopBarProps) {
  const [cityInput, setCityInput] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = cityInput.trim().replace(/市$/, '');
    if (!cleaned) return;
    onSelectCity(cleaned);
    setCityInput('');
  };

  const allLiveReady = Boolean(
    health?.amapWebService && health?.amapJsKey && health?.amapJsSecurity && health?.llmCopilot
  );
  const partialReady = Boolean(health?.amapWebService || health?.amapJsKey || health?.llmCopilot);

  return (
    <header className="relative z-30 flex items-center justify-between gap-2.5 px-3.5 py-1.5 min-h-[52px] bg-[#090d14]/92 backdrop-blur-xl border-b border-white/[0.075] shadow-[inset_0_-1px_0_rgba(255,255,255,0.02)] flex-wrap xl:flex-nowrap">
      {/* Left: Brand + City switcher + Search */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 shrink-0 pr-1">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center bg-[#0f1726] ring-1 ring-sky-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_16px_-4px_rgba(56,189,248,0.4)]"
            aria-hidden="true"
          >
            <Waves className="w-3.5 h-3.5 text-sky-300 stroke-[2.2]" />
          </div>
          <div className="flex items-baseline gap-1.5 leading-none">
            <span className="font-semibold text-[15px] tracking-tight text-slate-50">
              逐潮
            </span>
            <span className="font-mono-num text-[10px] tracking-[0.14em] text-slate-400 uppercase hidden sm:inline">
              TidePulse
            </span>
          </div>
        </div>

        <div className="h-4 w-px bg-white/[0.08] hidden md:block" aria-hidden="true" />

        {/* City Tabs (Monochrome Segment) */}
        <div className="segment-well flex items-center gap-0.5 p-0.5 rounded-lg">
          {PRESET_CITY_LIST.map((preset) => {
            const active = city === preset.city;
            return (
              <button
                key={preset.city}
                type="button"
                onClick={() => onSelectCity(preset.city)}
                className={`px-2.5 py-1 rounded-[6px] text-[12px] font-medium whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-100 text-[#070a10] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.4)]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
                }`}
              >
                {preset.city}
              </button>
            );
          })}
          {!PRESET_CITY_LIST.some((p) => p.city === city) && (
            <span className="px-2.5 py-1 rounded-[6px] text-[12px] font-semibold bg-sky-400/15 text-sky-200 border border-sky-400/30 whitespace-nowrap">
              {city}
            </span>
          )}
        </div>

        {/* City Search */}
        <form onSubmit={handleSubmit} className="hidden lg:flex items-center relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={cityInput}
            onChange={(e) => setCityInput(e.target.value)}
            placeholder="搜城市"
            aria-label="搜索全国任意城市"
            className="w-[82px] focus:w-[136px] transition-[width,border-color,background-color] duration-200 pl-7 pr-2 py-1 rounded-lg bg-white/[0.03] focus:bg-white/[0.06] border border-white/[0.075] focus:border-sky-400/45 text-[12px] text-slate-100 placeholder:text-slate-500"
          />
        </form>
      </div>

      {/* Center: Business Mode Pills + Custom AI Business */}
      <div className="segment-well flex items-center gap-0.5 p-0.5 rounded-lg overflow-x-auto max-w-full">
        {PRESET_BUSINESS_KEYS.map((bt) => {
          const prof = BUSINESS_PROFILES[bt];
          const active = businessType === bt;
          return (
            <button
              key={bt}
              type="button"
              onClick={() => onSelectBusiness(bt)}
              title={prof.tagline}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] font-medium whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-slate-100 text-[#070a10] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.4)]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
              }`}
            >
              {BUSINESS_ICONS[bt]}
              <span>{prof.shortLabel}</span>
            </button>
          );
        })}

        <div className="h-3.5 w-px bg-white/[0.08] mx-0.5 shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenCustomBusiness}
          title={customProfile ? `编辑自定义业态：${customProfile.label}` : '输入任意业态名称和描述，由 AI 自动分析建模'}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] font-medium whitespace-nowrap cursor-pointer ${
            businessType === 'custom'
              ? 'bg-violet-500/22 text-violet-100 border border-violet-400/45 font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              : 'text-violet-300/90 hover:text-violet-100 hover:bg-violet-500/12 border border-transparent'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5 shrink-0" />
          <span>{businessType === 'custom' && customProfile ? customProfile.shortLabel : '自定义'}</span>
        </button>
      </div>

      {/* Right: Day Type + Weather + Rain Plan B + Status */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Workday / Holiday Toggle (Monochrome + subtle semantic dot) */}
        <div
          role="group"
          aria-label="潮汐日类型"
          className="segment-well flex items-center gap-0.5 p-0.5 rounded-lg"
        >
          <button
            type="button"
            onClick={() => onChangeDayType('workday')}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-[6px] text-[11px] font-medium whitespace-nowrap cursor-pointer ${
              dayType === 'workday'
                ? 'bg-white/[0.11] text-slate-50 font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                dayType === 'workday' ? 'bg-amber-400' : 'bg-slate-600'
              }`}
              aria-hidden="true"
            />
            <span>工作日</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeDayType('holiday')}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-[6px] text-[11px] font-medium whitespace-nowrap cursor-pointer ${
              dayType === 'holiday'
                ? 'bg-white/[0.11] text-slate-50 font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                dayType === 'holiday' ? 'bg-violet-400' : 'bg-slate-600'
              }`}
              aria-hidden="true"
            />
            <span>节假日</span>
          </button>
        </div>

        {/* Live Weather Readout */}
        <div className="hidden 2xl:flex items-center gap-1.5 text-[11px] px-2 py-1 text-slate-300 whitespace-nowrap">
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 text-sky-300 animate-spin" />
          ) : weather?.isRainy ? (
            <CloudRain className="w-3.5 h-3.5 text-rose-400" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-amber-300/90" />
          )}
          <span className="font-mono-num">
            {weather ? `${weather.condition} ${weather.temperature}℃` : '同步中'}
          </span>
        </div>

        {/* Rain Plan B Trigger */}
        <button
          type="button"
          onClick={() => onChangeWeatherMode(weatherMode === 'rain_storm' ? 'live' : 'rain_storm')}
          title="一键模拟暴雨天气切换室内避雨 Plan B"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border whitespace-nowrap cursor-pointer ${
            weatherMode === 'rain_storm'
              ? 'bg-rose-500/20 text-rose-200 border-rose-400/50 shadow-[0_0_18px_-6px_rgba(251,113,133,0.6)] font-semibold'
              : 'bg-white/[0.03] text-slate-300 border-white/[0.09] hover:border-rose-400/40 hover:text-rose-200 hover:bg-rose-500/10'
          }`}
        >
          {weatherMode === 'rain_storm' ? (
            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-rain-dot" aria-hidden="true" />
          ) : (
            <CloudRain className="w-3.5 h-3.5 text-slate-400" />
          )}
          <span>{weatherMode === 'rain_storm' ? '避雨模式' : '暴雨PlanB'}</span>
        </button>

        {/* System Status & Config */}
        <button
          type="button"
          onClick={onOpenConfigHelp}
          title={allLiveReady ? '全部实时能力已接入' : '查看高德/千舆/DeepSeek 接入状态'}
          aria-label="查看接口接入状态"
          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-slate-300 hover:text-slate-100 cursor-pointer"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              allLiveReady
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                : partialReady
                  ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]'
                  : 'bg-slate-500'
            }`}
            aria-hidden="true"
          />
          <Settings2 className="w-3.5 h-3.5 text-slate-400" />
        </button>
      </div>
    </header>
  );
}
