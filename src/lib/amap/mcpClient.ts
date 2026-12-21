import { makeTelemetryId } from '@/lib/amap/cache';
import { getWebServiceKey } from '@/lib/amap/webApi';
import { ApiTelemetryItem, PersonalMapResult, ScheduledStop } from '@/types/popup';

const AMAP_MCP_BASE = 'https://mcp.amap.com/mcp';
const MCP_TIMEOUT_MS = 10000;

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    [key: string]: unknown;
  };
  error?: { code: number; message: string };
}

function parseSseOrJson(raw: string, contentType: string): JsonRpcResponse | null {
  if (contentType.includes('text/event-stream') || raw.startsWith('event:') || raw.startsWith('data:')) {
    const lines = raw.split(/\r?\n/);
    let lastJson: JsonRpcResponse | null = null;
    for (const line of lines) {
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          lastJson = JSON.parse(payload) as JsonRpcResponse;
        } catch {
          // ignore non-json SSE line
        }
      }
    }
    return lastJson;
  }
  try {
    return JSON.parse(raw) as JsonRpcResponse;
  } catch {
    return null;
  }
}

async function postMcpRpc(
  endpoint: string,
  body: Record<string, unknown>,
  sessionId?: string | null
): Promise<{ data: JsonRpcResponse | null; sessionId: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MCP_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (sessionId) {
      headers['Mcp-Session-Id'] = sessionId;
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
    const newSessionId = res.headers.get('mcp-session-id') || sessionId || null;
    if (!res.ok) {
      throw new Error(`MCP HTTP ${res.status}`);
    }
    const raw = await res.text();
    const contentType = res.headers.get('content-type') || '';
    return { data: parseSseOrJson(raw, contentType), sessionId: newSessionId };
  } finally {
    clearTimeout(timer);
  }
}

export async function callAmapMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  endpointOverride?: string
): Promise<{ text: string; raw: JsonRpcResponse | null }> {
  const key = getWebServiceKey();
  if (!key) throw new Error('AMAP_WEB_SERVICE_KEY 未配置');

  const base = endpointOverride || AMAP_MCP_BASE;
  const endpoint = base.includes('key=')
    ? base
    : `${base}${base.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`;

  // 1. initialize
  const initRes = await postMcpRpc(endpoint, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'popup-pulse', version: '1.0.0' },
    },
  });

  const sessionId = initRes.sessionId;

  // 2. notifications/initialized (best effort)
  try {
    await postMcpRpc(
      endpoint,
      {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      },
      sessionId
    );
  } catch {
    // Some stateless gateways reject notifications; safe to ignore
  }

  // 3. tools/call
  const callRes = await postMcpRpc(
    endpoint,
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: args,
      },
    },
    sessionId
  );

  if (callRes.data?.error) {
    throw new Error(callRes.data.error.message || 'MCP tool error');
  }

  const text =
    callRes.data?.result?.content
      ?.map((c) => c.text || '')
      .filter(Boolean)
      .join('\n') || '';

  return { text, raw: callRes.data };
}

function buildFallbackRouteUri(stops: ScheduledStop[]): string {
  if (stops.length === 0) return 'https://uri.amap.com';
  if (stops.length === 1) {
    const s = stops[0].spot;
    return `https://uri.amap.com/marker?position=${s.lng},${s.lat}&name=${encodeURIComponent(s.name)}&src=popup-pulse&callnative=1`;
  }
  const from = stops[0].spot;
  const to = stops[stops.length - 1].spot;
  const via = stops.slice(1, -1).map((x) => `${x.spot.lng},${x.spot.lat}`).join(';');
  const params = new URLSearchParams({
    from: `${from.lng},${from.lat},${from.name}`,
    to: `${to.lng},${to.lat},${to.name}`,
    mode: 'car',
    policy: '1',
    src: 'popup-pulse',
    callnative: '1',
  });
  if (via) params.set('via', via);
  return `https://uri.amap.com/navigation?${params.toString()}`;
}

function extractUrlFromText(text: string): string | undefined {
  const match = text.match(/https?:\/\/[^\s"'<>)]+/);
  return match?.[0];
}

export async function createPersonalMap(
  orgName: string,
  stops: ScheduledStop[]
): Promise<PersonalMapResult> {
  const started = Date.now();
  const stopLinks = stops.map((st) => ({
    slotId: st.slotId,
    slotLabel: st.slotLabel,
    timeRange: st.timeRange,
    name: st.spot.name,
    lng: st.spot.lng,
    lat: st.spot.lat,
    naviUrl: `https://uri.amap.com/navigation?to=${st.spot.lng},${st.spot.lat},${encodeURIComponent(st.spot.name)}&mode=car&src=popup-pulse&callnative=1`,
  }));
  const routeNaviUrl = buildFallbackRouteUri(stops);

  const key = getWebServiceKey();
  if (!key) {
    return {
      title: orgName,
      source: 'uri_fallback',
      mapUrl: routeNaviUrl,
      stopLinks,
      routeNaviUrl,
      telemetry: {
        id: makeTelemetryId('mcp-map'),
        service: 'mcp_personal_map',
        label: '高德 MCP 2.0 专属地图',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: '未配置 AMAP_WEB_SERVICE_KEY，已生成官方 URI 唤端导航链接',
        timestamp: new Date().toISOString(),
      },
      rawSummary: '已按早→午→晚顺序生成高德官方多途经点驾车唤端链接；配置 Web 服务 Key 后将调用 maps_schema_personal_map 生成私有专属地图。',
    };
  }

  try {
    const lineList = [
      {
        title: orgName,
        pointInfoList: stops.map((st, idx) => ({
          name: `${idx + 1}. [${st.slotLabel}] ${st.spot.name}`,
          lon: st.spot.lng,
          lat: st.spot.lat,
          poiId: st.spot.id.startsWith('amap-') ? st.spot.id.slice(5) : undefined,
        })),
      },
    ];

    const { text } = await callAmapMcpTool('maps_schema_personal_map', {
      orgName,
      lineList,
    });

    const url = extractUrlFromText(text);
    let parsedUrl = url;
    if (!parsedUrl && text.trim().startsWith('{')) {
      try {
        const obj = JSON.parse(text) as Record<string, unknown>;
        if (typeof obj.schema === 'string') parsedUrl = obj.schema;
        else if (typeof obj.url === 'string') parsedUrl = obj.url;
      } catch {
        // ignore parse failure
      }
    }

    const finalUrl = parsedUrl || routeNaviUrl;
    const isNativeScheme = finalUrl.startsWith('amapuri://') || finalUrl.startsWith('iosamap://');

    return {
      title: orgName,
      source: parsedUrl ? 'mcp_live' : 'uri_fallback',
      mapUrl: isNativeScheme ? routeNaviUrl : finalUrl,
      mobileSchemeUrl: isNativeScheme ? finalUrl : undefined,
      stopLinks,
      routeNaviUrl,
      telemetry: {
        id: makeTelemetryId('mcp-map'),
        service: 'mcp_personal_map',
        label: '高德 MCP 2.0 专属地图',
        status: parsedUrl ? 'live' : 'fallback',
        latencyMs: Date.now() - started,
        detail: parsedUrl ? 'maps_schema_personal_map 调用成功' : 'MCP 返回未含外链，已补全官方 URI 导航链接',
        timestamp: new Date().toISOString(),
      },
      rawSummary: text.slice(0, 300) || undefined,
    };
  } catch (err) {
    return {
      title: orgName,
      source: 'uri_fallback',
      mapUrl: routeNaviUrl,
      stopLinks,
      routeNaviUrl,
      telemetry: {
        id: makeTelemetryId('mcp-map'),
        service: 'mcp_personal_map',
        label: '高德 MCP 2.0 专属地图',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: `MCP 降级为高德官方 URI 导航: ${(err as Error).message}`,
        timestamp: new Date().toISOString(),
      },
      rawSummary: `高德官方多点导航链接已就绪（MCP 暂不可用：${(err as Error).message}）。`,
    };
  }
}
