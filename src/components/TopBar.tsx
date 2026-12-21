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
  MapPin,
  Settings2,
} from 'lucide-react';
import { BUSINESS_PROFILES, PRESET_CITY_LIST } from '@/data/presets';
import { BusinessType, HealthStatus, WeatherMode, WeatherSnapshot } from '@/types/popup';

interface TopBarProps {
  city: string;
  businessType: BusinessType;
  weatherMode: WeatherMode;
  weather?: WeatherSnapshot;
  health?: HealthStatus;
  loading: boolean;
  onSelectCity: (city: string) => void;
  onSelectBusiness: (bt: BusinessType) => void;
  onChangeWeatherMode: (mode: WeatherMode) => void;
  onOpenConfigHelp: () => void;
}

const BUSINESS_ICONS: Record<BusinessType, React.ReactNode> = {
  coffee_truck: <Coffee className="w-3.5 h-3.5" />,
  trunk_market: <Car className="w-3.5 h-3.5" />,
  brand_popup: <Sparkles className="w-3.5 h-3.5" />,
  night_food: <UtensilsCrossed className="w-3.5 h-3.5" />,
};

export function TopBar({
  city,
  businessType,
  weatherMode,
  weather,
  health,
  loading,
  onSelectCity,
  onSelectBusiness,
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
    <header className="glass-panel relative z-30 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-700/50">
      {/* Brand + City Switcher */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 via-cyan-500 to-purple-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <MapPin className="w-4 h-4 text-white" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-sm tracking-wide text-white">游击铺</span>
              <span className="text-[11px] font-semibold tracking-wider text-cyan-300 bg-cyan-500/15 border border-cyan-500/30 px-1.5 py-0.5 rounded">
                PopUpPulse
              </span>
            </div>
            <p className="text-[10px] text-slate-400 hidden sm:block">分时追流 · 高德千舆动态调度</p>
          </div>
        </div>

        <div className="h-6 w-px bg-slate-700/70 hidden md:block" />

        {/* Preset Cities */}
        <div className="flex items-center gap-1 bg-slate-900/70 p-0.5 rounded-lg border border-slate-700/60">
          {PRESET_CITY_LIST.map((preset) => {
            const active = city === preset.city;
            return (
              <button
                key={preset.city}
                type="button"
                onClick={() => onSelectCity(preset.city)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-cyan-500 text-slate-950 shadow-sm shadow-cyan-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {preset.city}
              </button>
            );
          })}
          {!PRESET_CITY_LIST.some((p) => p.city === city) && (
            <span className="px-2 py-1 rounded-md text-xs font-medium bg-cyan-500/20 text-cyan-200 border border-cyan-500/40">
              {city}
            </span>
          )}
        </div>

        {/* National City Search */}
        <form onSubmit={handleSubmit} className="hidden lg:flex items-center relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={cityInput}
            onChange={(e) => setCityInput(e.target.value)}
            placeholder="搜全国任意城市..."
            aria-label="搜索全国任意城市"
            className="w-36 focus:w-44 transition-all pl-8 pr-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-700/60 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
          />
        </form>
      </div>

      {/* Business Mode Pills */}
      <div className="flex items-center gap-1 bg-slate-900/70 p-0.5 rounded-lg border border-slate-700/60 overflow-x-auto">
        {(Object.keys(BUSINESS_PROFILES) as BusinessType[]).map((bt) => {
          const prof = BUSINESS_PROFILES[bt];
          const active = businessType === bt;
          return (
            <button
              key={bt}
              type="button"
              onClick={() => onSelectBusiness(bt)}
              title={prof.tagline}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                active
                  ? 'bg-slate-100 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              {BUSINESS_ICONS[bt]}
              <span>{prof.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Weather Plan B + Key Status */}
      <div className="flex items-center gap-2">
        {loading && (
          <div className="flex items-center gap-1 text-[11px] text-cyan-300 px-2 py-1 rounded bg-cyan-500/10 border border-cyan-500/25">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>算子推演中</span>
          </div>
        )}

        <div className="hidden sm:flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-slate-900/75 border border-slate-700/60 text-slate-200">
          {weather?.isRainy ? (
            <CloudRain className="w-3.5 h-3.5 text-rose-400" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span>{weather ? `${weather.condition} ${weather.temperature}℃` : '天气同步中'}</span>
          {weather?.source === 'live' && (
            <span className="text-[10px] text-emerald-400 bg-emerald-500/15 px-1 rounded">实时</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onChangeWeatherMode(weatherMode === 'rain_storm' ? 'live' : 'rain_storm')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer border ${
            weatherMode === 'rain_storm'
              ? 'bg-rose-500 text-white border-rose-400 shadow-lg shadow-rose-500/30'
              : 'bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25'
          }`}
        >
          <CloudRain className="w-3.5 h-3.5" />
          <span>{weatherMode === 'rain_storm' ? '已启用暴雨 Plan B' : '模拟暴雨 Plan B'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenConfigHelp}
          title="查看高德/千舆/DeepSeek 接入状态"
          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
            allLiveReady
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
              : partialReady
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                : 'bg-slate-800/80 text-slate-300 border-slate-600/60 hover:bg-slate-700'
          }`}
        >
          {allLiveReady ? (
            <ShieldCheck className="w-3.5 h-3.5" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5" />
          )}
          <span className="hidden xl:inline">
            {allLiveReady ? '全量实时' : partialReady ? '部分实时' : '示范模式'}
          </span>
          <Settings2 className="w-3 h-3 opacity-70" />
        </button>
      </div>
    </header>
  );
}
