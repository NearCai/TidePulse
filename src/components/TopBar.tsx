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
  ShieldCheck,
  AlertCircle,
  Loader2,
  Waves,
  Settings2,
  Briefcase,
  CalendarHeart,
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
  coffee_truck: <Coffee className="w-3.5 h-3.5" />,
  trunk_market: <Car className="w-3.5 h-3.5" />,
  brand_popup: <Sparkles className="w-3.5 h-3.5" />,
  night_food: <UtensilsCrossed className="w-3.5 h-3.5" />,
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
    <header className="glass-panel relative z-30 flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-700/45 min-h-[54px] flex-wrap xl:flex-nowrap">
      {/* Brand + City */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 via-cyan-400 to-violet-500 flex items-center justify-center shadow-lg shadow-cyan-500/25 ring-1 ring-white/25">
            <Waves className="w-4 h-4 text-slate-950 stroke-[2.5]" />
          </div>
          <div className="leading-none">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-[15px] tracking-wide bg-gradient-to-r from-white via-cyan-100 to-cyan-300 bg-clip-text text-transparent">
                逐潮
              </span>
              <span className="text-[10px] font-semibold tracking-widest text-cyan-300/95 bg-cyan-500/12 border border-cyan-400/30 px-1.5 py-0.5 rounded-md hidden sm:inline">
                TidePulse
              </span>
            </div>
            <p className="text-[10px] text-slate-400 mt-0.5 hidden 2xl:block">
              流动商业分时追流 · 高德千舆
            </p>
          </div>
        </div>

        <div className="h-5 w-px bg-slate-700/60 hidden md:block" />

        {/* City Tabs */}
        <div className="flex items-center gap-0.5 bg-slate-950/60 p-0.5 rounded-lg border border-slate-700/50">
          {PRESET_CITY_LIST.map((preset) => {
            const active = city === preset.city;
            return (
              <button
                key={preset.city}
                type="button"
                onClick={() => onSelectCity(preset.city)}
                className={`px-2 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-cyan-400 text-slate-950 shadow-sm shadow-cyan-400/30 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                }`}
              >
                {preset.city}
              </button>
            );
          })}
          {!PRESET_CITY_LIST.some((p) => p.city === city) && (
            <span className="px-2 py-1 rounded-md text-xs font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40">
              {city}
            </span>
          )}
        </div>

        {/* City Search */}
        <form onSubmit={handleSubmit} className="hidden lg:flex items-center relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={cityInput}
            onChange={(e) => setCityInput(e.target.value)}
            placeholder="搜城市..."
            aria-label="搜索全国任意城市"
            className="w-24 focus:w-36 transition-all pl-7 pr-2 py-1 rounded-lg bg-slate-950/60 border border-slate-700/50 text-xs text-slate-100 placeholder:text-slate-500"
          />
        </form>
      </div>

      {/* Business Mode Pills + Custom AI Business */}
      <div className="flex items-center gap-0.5 bg-slate-950/60 p-0.5 rounded-lg border border-slate-700/50 overflow-x-auto">
        {PRESET_BUSINESS_KEYS.map((bt) => {
          const prof = BUSINESS_PROFILES[bt];
          const active = businessType === bt;
          return (
            <button
              key={bt}
              type="button"
              onClick={() => onSelectBusiness(bt)}
              title={prof.tagline}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                active
                  ? 'bg-white text-slate-950 font-semibold shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
            >
              {BUSINESS_ICONS[bt]}
              <span>{prof.shortLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenCustomBusiness}
          title={customProfile ? `编辑自定义业态：${customProfile.label}` : '输入任意业态名称和描述，由 AI 自动分析建模'}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
            businessType === 'custom'
              ? 'bg-gradient-to-r from-violet-500 to-cyan-400 text-slate-950 shadow-sm'
              : 'text-violet-300 hover:text-white hover:bg-violet-500/25 border border-violet-500/35'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>{businessType === 'custom' && customProfile ? customProfile.shortLabel : '+ 自定义'}</span>
        </button>
      </div>

      {/* Day Type (Workday / Holiday) + Weather Plan B + Live Status */}
      <div className="flex items-center gap-1.5">
        <div
          role="group"
          aria-label="潮汐日类型"
          className="flex items-center gap-0.5 bg-slate-950/60 p-0.5 rounded-lg border border-slate-700/50"
        >
          <button
            type="button"
            onClick={() => onChangeDayType('workday')}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer ${
              dayType === 'workday'
                ? 'bg-amber-400 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            <Briefcase className="w-3 h-3" />
            <span>工作日</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeDayType('holiday')}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer ${
              dayType === 'holiday'
                ? 'bg-fuchsia-400 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            <CalendarHeart className="w-3 h-3" />
            <span>节假日</span>
          </button>
        </div>

        {loading && (
          <div className="flex items-center gap-1 text-[11px] text-cyan-300 px-1.5 py-1 rounded-lg bg-cyan-500/12 border border-cyan-500/30">
            <Loader2 className="w-3 h-3 animate-spin" />
          </div>
        )}

        <div className="hidden 2xl:flex items-center gap-1.5 text-xs px-2 py-1 rounded-lg bg-slate-950/60 border border-slate-700/50 text-slate-200">
          {weather?.isRainy ? (
            <CloudRain className="w-3.5 h-3.5 text-rose-400" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span className="tabular-nums">
            {weather ? `${weather.condition} ${weather.temperature}℃` : '同步中'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onChangeWeatherMode(weatherMode === 'rain_storm' ? 'live' : 'rain_storm')}
          title="一键模拟暴雨天气切换室内避雨 Plan B"
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer border whitespace-nowrap ${
            weatherMode === 'rain_storm'
              ? 'bg-rose-500 text-white border-rose-400 shadow-lg shadow-rose-500/30'
              : 'bg-rose-500/12 text-rose-300 border-rose-500/35 hover:bg-rose-500/22'
          }`}
        >
          <CloudRain className="w-3.5 h-3.5" />
          <span>{weatherMode === 'rain_storm' ? '避雨中' : '暴雨PlanB'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenConfigHelp}
          title="查看高德/千舆/DeepSeek 接入状态"
          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
            allLiveReady
              ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/22'
              : partialReady
                ? 'bg-amber-500/12 text-amber-300 border-amber-500/35 hover:bg-amber-500/22'
                : 'bg-slate-800/70 text-slate-300 border-slate-600/50 hover:bg-slate-700'
          }`}
        >
          {allLiveReady ? (
            <ShieldCheck className="w-3.5 h-3.5" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5" />
          )}
          <Settings2 className="w-3 h-3 opacity-75" />
        </button>
      </div>
    </header>
  );
}
