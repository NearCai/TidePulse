import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { makeTelemetryId } from '@/lib/amap/cache';
import { CopilotResponse, MapCommand, ScheduleResponse } from '@/types/popup';

const Schema = z.object({
  message: z.string().min(1).max(1000),
  schedule: z.any(),
});

function buildRuleFallback(message: string, schedule: ScheduleResponse): CopilotResponse {
  const q = message.trim();
  const commands: MapCommand[] = [];
  let reply = '';
  const followUps: string[] = [];

  if (/周末|节假日|假期|放假|休息日/.test(q)) {
    commands.push({ type: 'set_day_type', dayType: 'holiday' });
    reply = `已为你切换为「周末/节假日潮汐模式」！写字楼热度下调，引擎已主动把客流重心转向滨水公园、文创园、夜市与商场中庭。`;
    followUps.push('切回工作日模式对比', '模拟周末午后突发降雨');
  } else if (/工作日|周一|上班/.test(q)) {
    commands.push({ type: 'set_day_type', dayType: 'workday' });
    reply = `已切换回「工作日通勤潮汐模式」，强化早高峰写字楼与地铁商业广场的刚需转化权重。`;
    followUps.push('对比周末节假日选点差异', '开启实时路况图层');
  } else if (/暴雨|下雨|雨水|plan\s*b|避雨/i.test(q)) {
    commands.push({ type: 'set_weather', weatherMode: 'rain_storm' });
    reply = `已激活「模拟暴雨 Plan B」！确定性调度引擎正在把 ${schedule.city} 的露天点位自动替换为室内商业中庭/连廊，并按防折返策略重算路线与净利。`;
    followUps.push('切回晴天对比净利差异', '开启实时路况图层');
  } else if (/路况|拥堵|交通/.test(q)) {
    commands.push({ type: 'toggle_traffic', show: true });
    commands.push({ type: 'set_route_strategy', strategy: '32' });
    reply = `已开启高德实时路况图层，并将驾车策略切换为「躲避拥堵（strategy=32）」。`;
    followUps.push('切换为距离最短路线', '查看早午晚转场红绿灯');
  } else if (/最短|少绕/.test(q)) {
    commands.push({ type: 'set_route_strategy', strategy: '34' });
    reply = `已将高德 v5 驾车路线策略切换为「距离最短（strategy=34）」，重新核算转场油电成本。`;
    followUps.push('切换为躲避拥堵', '生成高德专属出摊地图');
  } else if (/红绿灯/.test(q)) {
    commands.push({ type: 'set_route_strategy', strategy: '33' });
    reply = `已将高德 v5 驾车路线策略切换为「少红绿灯（strategy=33）」。`;
    followUps.push('开启实时路况图层');
  } else if (/等时圈|步行圈|覆盖/.test(q)) {
    const slotId = /晚/.test(q) ? 'evening' : /午|下/.test(q) ? 'afternoon' : 'morning';
    commands.push({ type: 'fetch_isochrone', slotId });
    reply = `正在为「${slotId === 'morning' ? '早高峰' : slotId === 'afternoon' ? '午后' : '晚间'}」点位调用千舆 isochrone 绘制 15 分钟真实步行等时圈。`;
    followUps.push('开启竞品红点图层', '生成高德专属出摊地图');
  } else if (/晴天|恢复|不下了/.test(q)) {
    commands.push({ type: 'set_weather', weatherMode: 'clear' });
    reply = `已切换为「晴朗少云」模式，重新释放滨水公园、文创街区与夜市等露天高潮汐点位。`;
    followUps.push('对比早午晚备货分配', '把晚间换成竞品更少的点位');
  } else if (/成都/.test(q)) {
    commands.push({ type: 'set_city', city: '成都' });
    reply = `正在切换至「成都」公园城市示范沙盘。`;
    followUps.push('模拟成都午后突发降雨', '绘制晚间 15 分钟步行等时圈');
  } else if (/上海/.test(q)) {
    commands.push({ type: 'set_city', city: '上海' });
    reply = `正在切换至「上海」精品轻零售与快闪示范沙盘。`;
    followUps.push('模拟上海暴雨 Plan B', '把早高峰换成竞品更少的园区');
  } else if (/竞品|红海|竞争/.test(q)) {
    commands.push({ type: 'toggle_competitors', show: true });
    const targetStop = /晚/.test(q)
      ? schedule.stops[2]
      : /午|下/.test(q)
        ? schedule.stops[1]
        : schedule.stops[0];
    const leastCrowded = [...schedule.allCandidates]
      .filter((c) => !schedule.stops.some((s) => s.spot.id === c.id))
      .sort((a, b) => a.competitorCount - b.competitorCount)[0];
    if (targetStop && leastCrowded) {
      commands.push({ type: 'pin_stop', slotId: targetStop.slotId, spotId: leastCrowded.id });
      commands.push({ type: 'fly_to', lng: leastCrowded.lng, lat: leastCrowded.lat, zoom: 14, slotId: targetStop.slotId });
      reply = `已打开竞品红点图层，并将「${targetStop.slotLabel}」替换为 500m 竞品仅 ${leastCrowded.competitorCount} 家的蓝海载体「${leastCrowded.name}」，地图已飞跃聚焦。`;
    } else {
      reply = `已为你开启地图竞品分布红点图层。`;
    }
    followUps.push('查看三层计算证据链', '一键生成高德专属出摊地图');
  } else if (/专属地图|导航|高德/.test(q)) {
    commands.push({ type: 'open_personal_map' });
    reply = `已唤起「逐潮」高德专属出摊地图弹窗，扫码即可把早→午→晚 3 个点位导入手机高德 App！`;
    followUps.push('导出今日出摊执行单', '切换到 3D 视角');
  } else {
    const lines = schedule.stops.map(
      (s) => `• ${s.slotLabel}「${s.spot.name}」：备货 ${s.financials.recommendedStock}，净利 ¥${s.financials.netProfit}，竞品 ${s.spot.competitorCount} 家`
    );
    reply = `当前「${schedule.city}」三段联合最优方案（路线评级：${schedule.routeQuality.rating}，全天净利 ¥${schedule.kpis.totalNetProfit}，总转场 ${schedule.kpis.totalTransferKm}km）：\n${lines.join('\n')}`;
    followUps.push('开启实时路况图层', '绘制早高峰 15 分钟步行等时圈', '如果下午突发暴雨怎么切室内 Plan B？');
  }

  return {
    reply,
    mapCommands: commands,
    suggestedFollowUps: followUps,
    mode: 'rule_fallback',
    model: 'local-spatial-router',
    telemetry: {
      id: makeTelemetryId('llm'),
      service: 'llm_copilot',
      label: 'AI 调度官（本地规则路由）',
      status: 'fallback',
      latencyMs: 6,
      detail: '未配置 LLM_API_KEY，已由确定性空间指令路由响应',
      timestamp: new Date().toISOString(),
    },
  };
}

export async function POST(req: NextRequest) {
  const started = Date.now();
  try {
    const json = await req.json();
    const parsed = Schema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid copilot request' }, { status: 400 });
    }

    const { message } = parsed.data;
    const schedule = parsed.data.schedule as ScheduleResponse;
    const apiKey = (process.env.LLM_API_KEY || '').trim();
    const baseUrl = (process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1').trim().replace(/\/$/, '');
    const model = (process.env.LLM_MODEL || 'deepseek-chat').trim();

    if (!apiKey) {
      return NextResponse.json(buildRuleFallback(message, schedule));
    }

    const systemPrompt = `你是「逐潮 TidePulse」的 AI 空间调度官，负责协助流动商业主理人动态优化早/午/晚三段出摊路线。
你必须严格只返回合法的 JSON 对象（不要用 markdown 代码块包裹，不要有多余文字），结构如下：
{
  "reply": "给用户的中文回复，精炼专业、引用真实数字、不编造数据",
  "mapCommands": [
    // 支持的指令类型：
    // {"type":"fly_to","lng":121.5,"lat":31.2,"zoom":15,"slotId":"morning|afternoon|evening"}
    // {"type":"set_weather","weatherMode":"live|clear|rain_storm"}
    // {"type":"set_day_type","dayType":"workday|holiday"}
    // {"type":"set_city","city":"上海"}
    // {"type":"set_business","businessType":"coffee_truck|trunk_market|brand_popup|night_food"}
    // {"type":"set_route_strategy","strategy":"32|38|33|34"} (32躲避拥堵 38速度最快 33少红绿灯 34距离最短)
    // {"type":"toggle_traffic","show":true}
    // {"type":"fetch_isochrone","slotId":"morning|afternoon|evening"}
    // {"type":"pin_stop","slotId":"morning|afternoon|evening","spotId":"候选点ID"}
    // {"type":"set_hour","hour":20}
    // {"type":"toggle_competitors","show":true}
    // {"type":"set_view_mode","mode":"2D|3D"}
    // {"type":"open_personal_map"}
  ],
  "suggestedFollowUps": ["2-3个简短后续建议"]
}
规则：
1. 所有财务、备货、评分、竞品、路线合理性数字必须严格来自下方当前上下文，绝不能瞎编。
2. 当用户要换点时，从候选池里挑真实存在的 spotId 放入 pin_stop，并配合 fly_to。
3. 当用户问暴雨/下雨/避雨时，发出 set_weather=rain_storm。
4. 当用户问路况/拥堵/路线策略/等时圈时，对应发出 toggle_traffic / set_route_strategy / fetch_isochrone。`;

    const compactContext = {
      city: schedule.city,
      dayType: schedule.dayType,
      businessType: schedule.businessType,
      businessName: schedule.activeProfile?.label,
      competitorKeyword: schedule.activeProfile?.competitorKeyword,
      routeStrategy: schedule.routeStrategy,
      routeQuality: schedule.routeQuality,
      weather: schedule.weather,
      kpis: schedule.kpis,
      currentStops: schedule.stops.map((s) => ({
        slotId: s.slotId,
        slotLabel: s.slotLabel,
        timeRange: s.timeRange,
        spotId: s.spot.id,
        name: s.spot.name,
        lng: s.spot.lng,
        lat: s.spot.lat,
        indoorCapable: s.spot.indoorCapable,
        competitorCount: s.spot.competitorCount,
        score: s.score.totalScore,
        recommendedStock: s.financials.recommendedStock,
        netProfit: s.financials.netProfit,
        transferKm: s.transferFromPrevKm,
        transferMin: s.transferFromPrevMin,
        trafficLights: s.trafficLights,
      })),
      candidatePool: schedule.allCandidates.map((c) => ({
        spotId: c.id,
        name: c.name,
        venueType: c.venueType,
        indoorCapable: c.indoorCapable,
        competitorCount: c.competitorCount,
        lng: c.lng,
        lat: c.lat,
      })),
    };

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
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: `当前空间调度上下文：\n${JSON.stringify(compactContext)}\n\n用户指令：${message}`,
            },
          ],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`LLM HTTP ${res.status}`);
      }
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

    const parsedReply = JSON.parse(cleaned) as {
      reply?: string;
      mapCommands?: MapCommand[];
      suggestedFollowUps?: string[];
    };

    const result: CopilotResponse = {
      reply: parsedReply.reply || '已处理你的调度指令。',
      mapCommands: Array.isArray(parsedReply.mapCommands) ? parsedReply.mapCommands : [],
      suggestedFollowUps: Array.isArray(parsedReply.suggestedFollowUps)
        ? parsedReply.suggestedFollowUps.slice(0, 3)
        : [],
      mode: 'live_llm',
      model,
      telemetry: {
        id: makeTelemetryId('llm'),
        service: 'llm_copilot',
        label: `AI 调度官（${model}）`,
        status: 'live',
        latencyMs: Date.now() - started,
        detail: `返回 ${parsedReply.mapCommands?.length ?? 0} 条地图联动指令`,
        timestamp: new Date().toISOString(),
      },
    };

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({
      reply: `大模型调用暂未成功（${(err as Error).message}），请检查 .env.local 中的 LLM_API_KEY 与余额。`,
      mapCommands: [] as MapCommand[],
      suggestedFollowUps: ['模拟暴雨 Plan B', '把晚间换成竞品更少的点位'],
      mode: 'rule_fallback' as const,
      model: 'error-fallback',
      telemetry: {
        id: makeTelemetryId('llm'),
        service: 'llm_copilot' as const,
        label: 'AI 调度官（降级回退）',
        status: 'fallback' as const,
        latencyMs: Date.now() - started,
        detail: (err as Error).message,
        timestamp: new Date().toISOString(),
      },
    });
  }
}
