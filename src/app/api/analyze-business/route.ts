import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BUSINESS_PROFILES } from '@/data/presets';
import { makeTelemetryId } from '@/lib/amap/cache';
import { AnalyzeBusinessResponse, BusinessProfile, VenueType } from '@/types/popup';

const InputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().min(2).max(500),
  city: z.string().trim().max(40).optional().default('上海'),
});

const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};

const VENUE_KEYS: VenueType[] = [
  'office_hub',
  'park_waterfront',
  'creative_park',
  'night_market',
  'mall_atrium',
  'metro_plaza',
];

function sanitizeAffinityMap(
  raw: unknown,
  fallback: Record<VenueType, number>
): Record<VenueType, number> {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result = {} as Record<VenueType, number>;
  for (const key of VENUE_KEYS) {
    result[key] = Number(clampNum(obj[key], 0.2, 1.0, fallback[key]).toFixed(2));
  }
  return result;
}

function buildRuleFallback(name: string, description: string, city: string): AnalyzeBusinessResponse {
  const text = `${name} ${description}`;
  const isNight = /酒|精酿|微醺|烧烤|炸串|宵夜|小龙虾|夜市|热卤/.test(text);
  const isMorning = /早餐|包子|豆浆|贝果|三明治|咖啡|饭团|煎饼/.test(text);
  const isSweet = /甜品|蛋糕|冰淇淋|gelato|奶茶|柠檬茶|果汁|鲜果|烘焙|蛋挞/.test(text);
  const isPetOrCraft = /宠物|猫|狗|花|手作|香薰|饰品|潮玩|手办/.test(text);

  const base = isNight
    ? BUSINESS_PROFILES.night_food
    : isPetOrCraft
      ? BUSINESS_PROFILES.trunk_market
      : BUSINESS_PROFILES.coffee_truck;

  const competitorKeyword = isNight
    ? '精酿|烧烤|小吃|夜宵'
    : isMorning && /贝果|烘焙|面包/.test(text)
      ? '贝果|烘焙|面包|咖啡'
      : isSweet
        ? '甜品|烘焙|茶饮|冰淇淋'
        : isPetOrCraft
          ? '宠物|花店|文创|手作'
          : name.slice(0, 6);

  const unit = /酒|咖啡|茶|饮|汁/.test(text) ? '杯' : /花|饰|件|包|玩/.test(text) ? '件' : '份';
  const profile: BusinessProfile = {
    ...base,
    id: 'custom',
    label: name,
    shortLabel: name.slice(0, 5),
    tagline: `AI 自定义业态 · ${description.slice(0, 26)}${description.length > 26 ? '…' : ''}`,
    stockUnit: unit,
    competitorKeyword,
    customDescription: description,
    targetAudienceHint: isNight
      ? '夜生活青年 / Livehouse 客群 / 游客'
      : isMorning
        ? '通勤白领 / 写字楼早高峰刚需人群'
        : isPetOrCraft
          ? 'Z 世代潮人 / 宠物与生活方式爱好者'
          : '商圈年轻客群 / 家庭休闲消费者',
    aiStrategyAdvice: `基于「${name}」描述，建议在${city}以「${competitorKeyword}」为高德竞品扫描口径，${
      isNight
        ? '重点押注晚间夜市与滨河社交区，避开上午空置写字楼。'
        : isMorning
          ? '早间锁定高密度办公枢纽与地铁口，午后切向文创园/滨水区提高客单。'
          : '优先切入午后休闲与晚间高停留载体，兼顾天气应急室内中庭。'
    }`,
  };

  return {
    profile,
    reasoning: '基于本地语义规则推导业态参数（填入 LLM_API_KEY 可启用 DeepSeek 深度分析）。',
    mode: 'rule_fallback',
    telemetry: {
      id: makeTelemetryId('biz'),
      service: 'llm_business_analyzer',
      label: `AI 业态解析（${name.slice(0, 6)}）`,
      status: 'fallback',
      latencyMs: 5,
      detail: `规则推导关键词：${competitorKeyword}`,
      timestamp: new Date().toISOString(),
    },
  };
}

export async function POST(req: NextRequest) {
  const started = Date.now();
  try {
    const json = await req.json();
    const parsed = InputSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '请输入有效的业态名称和描述', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { name, description, city } = parsed.data;
    const apiKey = (process.env.LLM_API_KEY || '').trim();
    const baseUrl = (process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1').trim().replace(/\/$/, '');
    const model = (process.env.LLM_MODEL || 'deepseek-chat').trim();

    if (!apiKey) {
      return NextResponse.json(buildRuleFallback(name, description, city));
    }

    const systemPrompt = `你是「逐潮 TidePulse」的空间商业顾问。用户会输入一个自定义的流动商业/餐饮/快闪业态的名称与描述。
请分析该业态的消费时段、目标客群、天气敏感度、客单价毛利与竞品口径，严格只返回合法的 JSON 对象（不要用 markdown 代码块），格式如下：
{
  "shortLabel": "不超过5个汉字的简称",
  "tagline": "不超过24个字的一句话定位",
  "stockUnit": "杯|份|个|盒|串|件 之一",
  "competitorKeyword": "2到3个高德地图POI竞品搜索词，用|分隔，如 贝果|烘焙|面包",
  "competitionPenaltyPerSpot": 0.9到1.6之间的数字,
  "weatherSensitivity": 0.6到1.45之间的数字（户外越怕雨越高）,
  "defaultRoi": {
    "avgTicket": 10到200之间的数字（元）,
    "grossMargin": 0.35到0.82之间的数字,
    "maxDailyStock": 60到450之间的整数,
    "fixedDailyCost": 300到2000之间的整数,
    "costPerKm": 4到10之间的数字
  },
  "baseConversionRate": {
    "morning": 0.008到0.06之间的数字,
    "afternoon": 0.01到0.06之间的数字,
    "evening": 0.01到0.065之间的数字
  },
  "venueAffinity": {
    "morning": { "office_hub": 0.2~1, "park_waterfront": 0.2~1, "creative_park": 0.2~1, "night_market": 0.2~1, "mall_atrium": 0.2~1, "metro_plaza": 0.2~1 },
    "afternoon": { "office_hub": 0.2~1, "park_waterfront": 0.2~1, "creative_park": 0.2~1, "night_market": 0.2~1, "mall_atrium": 0.2~1, "metro_plaza": 0.2~1 },
    "evening": { "office_hub": 0.2~1, "park_waterfront": 0.2~1, "creative_park": 0.2~1, "night_market": 0.2~1, "mall_atrium": 0.2~1, "metro_plaza": 0.2~1 }
  },
  "targetAudienceHint": "简洁的目标客群画像",
  "aiStrategyAdvice": "80-150字结合该城市与业态特点的实战选点、选品与避坑建议",
  "reasoning": "一句话说明为什么这样配置权重"
}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16000);
    let rawContent = '';
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: `目标城市：${city}\n业态名称：${name}\n业态描述：${description}`,
            },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawContent = data.choices?.[0]?.message?.content || '';
    } finally {
      clearTimeout(timer);
    }

    const cleaned = rawContent
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();

    const raw = JSON.parse(cleaned) as Record<string, unknown>;
    const rawRoi = (raw.defaultRoi as Record<string, unknown>) || {};
    const rawConv = (raw.baseConversionRate as Record<string, unknown>) || {};
    const rawAff = (raw.venueAffinity as Record<string, unknown>) || {};
    const fb = BUSINESS_PROFILES.coffee_truck;

    const competitorKeyword =
      typeof raw.competitorKeyword === 'string' && raw.competitorKeyword.trim().length > 0
        ? raw.competitorKeyword.trim().slice(0, 32)
        : name.slice(0, 8);

    const profile: BusinessProfile = {
      id: 'custom',
      label: name,
      shortLabel:
        typeof raw.shortLabel === 'string' && raw.shortLabel.trim().length > 0
          ? raw.shortLabel.trim().slice(0, 6)
          : name.slice(0, 5),
      tagline:
        typeof raw.tagline === 'string' && raw.tagline.trim().length > 0
          ? raw.tagline.trim().slice(0, 48)
          : description.slice(0, 30),
      stockUnit:
        typeof raw.stockUnit === 'string' && raw.stockUnit.trim().length > 0
          ? raw.stockUnit.trim().slice(0, 2)
          : '份',
      competitorKeyword,
      competitionPenaltyPerSpot: Number(clampNum(raw.competitionPenaltyPerSpot, 0.8, 1.8, 1.25).toFixed(2)),
      weatherSensitivity: Number(clampNum(raw.weatherSensitivity, 0.5, 1.5, 1.05).toFixed(2)),
      defaultRoi: {
        avgTicket: Math.round(clampNum(rawRoi.avgTicket, 10, 200, 35)),
        grossMargin: Number(clampNum(rawRoi.grossMargin, 0.3, 0.85, 0.65).toFixed(2)),
        maxDailyStock: Math.round(clampNum(rawRoi.maxDailyStock, 40, 600, 200)),
        fixedDailyCost: Math.round(clampNum(rawRoi.fixedDailyCost, 200, 4000, 650)),
        costPerKm: Number(clampNum(rawRoi.costPerKm, 3, 15, 5).toFixed(1)),
      },
      baseConversionRate: {
        morning: Number(clampNum(rawConv.morning, 0.005, 0.07, 0.025).toFixed(3)),
        afternoon: Number(clampNum(rawConv.afternoon, 0.005, 0.07, 0.032).toFixed(3)),
        evening: Number(clampNum(rawConv.evening, 0.005, 0.08, 0.036).toFixed(3)),
      },
      venueAffinity: {
        morning: sanitizeAffinityMap(rawAff.morning, fb.venueAffinity.morning),
        afternoon: sanitizeAffinityMap(rawAff.afternoon, fb.venueAffinity.afternoon),
        evening: sanitizeAffinityMap(rawAff.evening, fb.venueAffinity.evening),
      },
      customDescription: description,
      targetAudienceHint:
        typeof raw.targetAudienceHint === 'string' ? raw.targetAudienceHint.trim().slice(0, 80) : undefined,
      aiStrategyAdvice:
        typeof raw.aiStrategyAdvice === 'string' ? raw.aiStrategyAdvice.trim().slice(0, 300) : undefined,
    };

    const result: AnalyzeBusinessResponse = {
      profile,
      reasoning:
        typeof raw.reasoning === 'string' && raw.reasoning.trim()
          ? raw.reasoning.trim()
          : `已由 ${model} 自动推导专属竞品扫描词与早/午/晚载体亲和度。`,
      mode: 'live_llm',
      telemetry: {
        id: makeTelemetryId('biz'),
        service: 'llm_business_analyzer',
        label: `AI 业态解析（${name.slice(0, 6)}）`,
        status: 'live',
        latencyMs: Date.now() - started,
        detail: `${model} · 竞品词: ${competitorKeyword}`,
        timestamp: new Date().toISOString(),
      },
    };

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      buildRuleFallback('自定义业态', (err as Error).message, '上海')
    );
  }
}
