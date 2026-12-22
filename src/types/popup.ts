export type BusinessType =
  | 'coffee_truck'
  | 'trunk_market'
  | 'brand_popup'
  | 'night_food'
  | 'custom';

export type PresetBusinessType = Exclude<BusinessType, 'custom'>;

export type DayType = 'workday' | 'holiday';

export type TimeSlotId = 'morning' | 'afternoon' | 'evening';

export type WeatherMode = 'live' | 'clear' | 'rain_storm';

export type RouteStrategy = '32' | '38' | '33' | '34';

export type TmcStatus = '畅通' | '缓行' | '拥堵' | '严重拥堵' | '未知';

export interface TmcSegment {
  status: TmcStatus;
  polyline: [number, number][];
}

export type VenueType =
  | 'office_hub'
  | 'park_waterfront'
  | 'creative_park'
  | 'night_market'
  | 'mall_atrium'
  | 'metro_plaza';

export interface RoiParams {
  avgTicket: number;       // 客单价（元）
  grossMargin: number;     // 毛利率（0.1 - 0.9）
  maxDailyStock: number;   // 全天最大备货量（份/杯）
  fixedDailyCost: number;  // 固定出摊日成本（场地+人工+电，元）
  costPerKm: number;       // 转场油电折算成本（元/km）
}

export interface BusinessProfile {
  id: BusinessType;
  label: string;
  shortLabel: string;
  tagline: string;
  stockUnit: string;
  competitorKeyword: string;
  competitionPenaltyPerSpot: number;
  weatherSensitivity: number; // 0.5 - 1.5
  defaultRoi: RoiParams;
  baseConversionRate: Record<TimeSlotId, number>;
  venueAffinity: Record<TimeSlotId, Record<VenueType, number>>; // 0.2 - 1.0
  customDescription?: string;
  aiStrategyAdvice?: string;
  targetAudienceHint?: string;
}

export interface CompetitorPoint {
  name: string;
  lng: number;
  lat: number;
  distanceM?: number;
  type?: string;
}

export interface CandidateSpot {
  id: string;
  amapPoiId?: string;
  city: string;
  name: string;
  district: string;
  address: string;
  lng: number; // GCJ-02
  lat: number; // GCJ-02
  venueType: VenueType;
  indoorCapable: boolean;
  tags: string[];
  audienceLabel: string;
  parkingNote: string;
  complianceNote: string;
  baseTraffic: number;          // 该点位日均高影响力参考基数
  tidalProfile: number[];       // 长度 24，每小时热度 0 - 100
  competitorCount: number;      // 500m 内同业竞品数量
  competitors?: CompetitorPoint[];
  competitorSource?: 'live' | 'cached' | 'preset';
  estimatedFootprintM?: number; // 热力半径
}

export interface ScoreBreakdown {
  tidalScore: number;         // 0 - 45
  audienceFitScore: number;   // 0 - 25
  competitionPenalty: number; // 0 - 18
  transferPenalty: number;    // 0 - 15
  weatherAdjustment: number;  // -28 to +12
  totalScore: number;         // 0 - 100
}

export interface StopFinancials {
  estimatedExposure: number;   // 时段曝光客流
  estimatedOrders: number;     // 理论预估单量
  recommendedStock: number;    // 受上限约束的建议备货量
  revenue: number;             // 营收（元）
  grossProfit: number;         // 毛利（元）
  transferCost: number;        // 本段转场油电成本（元）
  allocatedFixedCost: number;  // 分摊固定成本（元）
  netProfit: number;           // 预估净利（元）
}

export interface ScheduledStop {
  slotId: TimeSlotId;
  slotLabel: string;
  timeRange: string;
  color: string;
  spot: CandidateSpot;
  amapPoiId?: string;
  pinned: boolean;
  score: ScoreBreakdown;
  transferFromPrevKm: number;
  transferFromPrevMin: number;
  transferPolyline: [number, number][]; // GCJ-02 驾车路径折线
  tmcSegments?: TmcSegment[];
  trafficLights?: number;
  tolls?: number;
  routeSource: 'live' | 'cached' | 'estimated';
  financials: StopFinancials;
  alternatives: Array<{
    spot: CandidateSpot;
    score: ScoreBreakdown;
    estimatedNetProfit: number;
  }>;
  planBNote?: string;
}

export interface RouteQuality {
  zigzagRatio: number; // 直达距离 / 总转场距离（越接近 1 越顺路）
  rating: '极佳' | '合理' | '略绕行';
  note: string;
}

export interface ApiTelemetryItem {
  id: string;
  service:
    | 'weather'
    | 'poi_search'
    | 'competitor'
    | 'driving_route'
    | 'geocode'
    | 'mcp_personal_map'
    | 'qianyu_mcp'
    | 'llm_copilot'
    | 'llm_business_analyzer';
  label: string;
  status: 'live' | 'cached' | 'fallback';
  latencyMs: number;
  detail: string;
  timestamp: string;
}

export interface EvidenceTrace {
  dataLayer: Array<{
    label: string;
    value: string;
    source: 'live' | 'cached' | 'preset';
  }>;
  computeLayer: Array<{
    slotId: TimeSlotId;
    slotLabel: string;
    formula: string;
    inputs: string;
    result: string;
  }>;
  businessLayer: string[];
}

export interface WeatherSnapshot {
  city: string;
  condition: string;
  temperature: number;
  humidity?: number;
  windPower?: string;
  isRainy: boolean;
  mode: WeatherMode;
  source: 'live' | 'cached' | 'preset';
  reportTime?: string;
}

export interface ScheduleKpis {
  totalNetProfit: number;
  totalRevenue: number;
  totalExposure: number;
  totalOrders: number;
  totalStock: number;
  totalTransferKm: number;
  totalTransferMin: number;
  avgScore: number;
  indoorStopsCount: number;
}

export interface HourlyTidalPoint {
  hour: number;
  label: string;
  morningSpot: number;
  afternoonSpot: number;
  eveningSpot: number;
  combined: number;
  activeSlot: TimeSlotId | 'off';
}

export interface ScheduleResponse {
  city: string;
  adcode: string;
  center: [number, number];
  isPresetCity: boolean;
  businessType: BusinessType;
  activeProfile: BusinessProfile;
  dayType: DayType;
  routeStrategy: RouteStrategy;
  routeQuality: RouteQuality;
  weather: WeatherSnapshot;
  roiParams: RoiParams;
  stops: ScheduledStop[];
  allCandidates: CandidateSpot[];
  kpis: ScheduleKpis;
  hourlyTidal: HourlyTidalPoint[];
  evidence: EvidenceTrace;
  telemetry: ApiTelemetryItem[];
  generatedAt: string;
}

export type MapCommand =
  | { type: 'fly_to'; lng: number; lat: number; zoom?: number; slotId?: TimeSlotId }
  | { type: 'set_weather'; weatherMode: WeatherMode }
  | { type: 'set_day_type'; dayType: DayType }
  | { type: 'set_city'; city: string }
  | { type: 'set_business'; businessType: PresetBusinessType }
  | { type: 'set_route_strategy'; strategy: RouteStrategy }
  | { type: 'toggle_traffic'; show: boolean }
  | { type: 'fetch_isochrone'; slotId: TimeSlotId }
  | { type: 'pin_stop'; slotId: TimeSlotId; spotId: string }
  | { type: 'set_hour'; hour: number }
  | { type: 'toggle_competitors'; show: boolean }
  | { type: 'set_view_mode'; mode: '2D' | '3D' }
  | { type: 'open_personal_map' };

export interface CopilotResponse {
  reply: string;
  mapCommands: MapCommand[];
  suggestedFollowUps: string[];
  mode: 'live_llm' | 'rule_fallback';
  model: string;
  telemetry: ApiTelemetryItem;
}

export interface AnalyzeBusinessResponse {
  profile: BusinessProfile;
  reasoning: string;
  mode: 'live_llm' | 'rule_fallback';
  telemetry: ApiTelemetryItem;
}

export interface PersonalMapResult {
  mapUrl?: string;
  qrCodeUrl?: string;
  mobileSchemeUrl?: string;
  title: string;
  source: 'mcp_live' | 'uri_fallback';
  stopLinks: Array<{
    slotId: TimeSlotId;
    slotLabel: string;
    timeRange: string;
    name: string;
    lng: number;
    lat: number;
    poiId?: string;
    naviUrl: string;
  }>;
  routeNaviUrl: string;
  telemetry: ApiTelemetryItem;
  rawSummary?: string;
}

export interface QianyuInsightResult {
  spotId: string;
  spotName: string;
  city: string;
  source: 'qianyu_live' | 'cached' | 'spatial_fallback';
  peakHours: string;
  crowdPortrait: string;
  dwellMinutes: number;
  visitCount?: number;
  profileTags?: string[];
  hourlyStay?: number[];
  isochronePolygon?: [number, number][];
  conversionTip: string;
  evidenceItems: string[];
  toolsCalled?: string[];
  telemetry: ApiTelemetryItem;
}

export interface HealthStatus {
  amapWebService: boolean;
  amapJsKey: boolean;
  amapJsPublicKey?: string;
  amapJsSecurity: boolean;
  qianyuMcp: boolean;
  llmCopilot: boolean;
  llmModel: string;
  qianyuUrl: string;
}

export interface TimeSlotMeta {
  id: TimeSlotId;
  label: string;
  shortLabel: string;
  timeRange: string;
  hours: number[];
  color: string;
  accentBg: string;
  defaultHour: number;
}
