import { makeTelemetryId } from '@/lib/amap/cache';
import { getWebServiceKey, resolveAmapPoiId } from '@/lib/amap/webApi';
import { PersonalMapResult, ScheduledStop } from '@/types/popup';

const AMAP_MCP_BASE = 'https://mcp.amap.com/mcp';
const DEFAULT_QIANYU_MCP_URL = 'https://aicloud.amap.com/rest/api/qianyu/mcp';
const MCP_TIMEOUT_MS = 14000;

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

  const initRes = await postMcpRpc(endpoint, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'tide-pulse', version: '2.0.0' },
    },
  });

  const sessionId = initRes.sessionId;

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

function buildFallbackRouteUri(stops: Array<{ name: string; lng: number; lat: number }>): string {
  if (stops.length === 0) return 'https://uri.amap.com';
  if (stops.length === 1) {
    const s = stops[0];
    return `https://uri.amap.com/marker?position=${s.lng},${s.lat}&name=${encodeURIComponent(s.name)}&src=tide-pulse&callnative=1`;
  }
  const from = stops[0];
  const to = stops[stops.length - 1];
  const via = stops.slice(1, -1).map((x) => `${x.lng},${x.lat}`).join(';');
  const params = new URLSearchParams({
    from: `${from.lng},${from.lat},${from.name}`,
    to: `${to.lng},${to.lat},${to.name}`,
    mode: 'car',
    policy: '1',
    src: 'tide-pulse',
    callnative: '1',
  });
  if (via) params.set('via', via);
  return `https://uri.amap.com/navigation?${params.toString()}`;
}

function extractUrls(text: string): { schemaUrl?: string; qrCodeUrl?: string } {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const data = (obj.data as Record<string, unknown>) || obj;
      const schemaUrl =
        (typeof data.schemaUrl === 'string' && data.schemaUrl) ||
        (typeof data.schema === 'string' && data.schema) ||
        (typeof data.url === 'string' && data.url) ||
        undefined;
      const qrCodeUrl =
        (typeof data.qrCodeUrl === 'string' && data.qrCodeUrl) ||
        (typeof data.qrcode === 'string' && data.qrcode) ||
        undefined;
      if (schemaUrl || qrCodeUrl) return { schemaUrl, qrCodeUrl };
    } catch {
      // fall through to regex
    }
  }
  const httpMatch = text.match(/https?:\/\/[^\s"'<>)]+/);
  const uriMatch = text.match(/(?:amapuri|iosamap):\/\/[^\s"'<>)]+/);
  return {
    schemaUrl: uriMatch?.[0] || httpMatch?.[0],
    qrCodeUrl: undefined,
  };
}

export async function createPersonalMap(
  orgName: string,
  stops: ScheduledStop[]
): Promise<PersonalMapResult> {
  const started = Date.now();

  // 先并行解析每个点位的真实高德 poiId 与精确坐标
  const resolvedList = await Promise.all(
    stops.map(async (st) => {
      const resolved = await resolveAmapPoiId(st.spot);
      return {
        st,
        poiId: resolved.poiId,
        lng: resolved.lng,
        lat: resolved.lat,
      };
    })
  );

  const stopLinks = resolvedList.map(({ st, poiId, lng, lat }) => ({
    slotId: st.slotId,
    slotLabel: st.slotLabel,
    timeRange: st.timeRange,
    name: st.spot.name,
    lng,
    lat,
    poiId,
    naviUrl: `https://uri.amap.com/navigation?to=${lng},${lat},${encodeURIComponent(st.spot.name)}&mode=car&src=tide-pulse&callnative=1`,
  }));

  const routeNaviUrl = buildFallbackRouteUri(
    stopLinks.map((x) => ({ name: x.name, lng: x.lng, lat: x.lat }))
  );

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
        label: '高德专属地图（MCP 2.0）',
        status: 'fallback',
        latencyMs: Date.now() - started,
        detail: '未配置 AMAP_WEB_SERVICE_KEY，已生成官方 URI 多点导航链接',
        timestamp: new Date().toISOString(),
      },
      rawSummary: '已按早→午→晚顺序生成高德官方多途经点驾车唤端链接。',
    };
  }

  const allHavePoiId = resolvedList.every((x) => Boolean(x.poiId));
  const qianyuUrl = (process.env.QIANYU_MCP_URL || DEFAULT_QIANYU_MCP_URL).trim();

  // 1. 优先尝试高德 MCP 2.0 的 maps_schema_personal_map（无需扣千舆积分）
  const lineList = [
    {
      title: orgName,
      pointInfoList: resolvedList.map(({ st, poiId, lng, lat }, idx) => ({
        name: `${idx + 1}. [${st.slotLabel}] ${st.spot.name}`,
        lon: lng,
        lat,
        ...(poiId ? { poiId } : {}),
      })),
    },
  ];

  try {
    const { text } = await callAmapMcpTool('maps_schema_personal_map', {
      orgName,
      lineList,
    });
    const { schemaUrl, qrCodeUrl } = extractUrls(text);
    if (schemaUrl) {
      const isNative = schemaUrl.startsWith('amapuri://') || schemaUrl.startsWith('iosamap://');
      return {
        title: orgName,
        source: 'mcp_live',
        mapUrl: isNative ? routeNaviUrl : schemaUrl,
        mobileSchemeUrl: isNative ? schemaUrl : undefined,
        qrCodeUrl,
        stopLinks,
        routeNaviUrl,
        telemetry: {
          id: makeTelemetryId('mcp-map'),
          service: 'mcp_personal_map',
          label: '高德 MCP 2.0 专属地图',
          status: 'live',
          latencyMs: Date.now() - started,
          detail: `maps_schema_personal_map 成功（已对齐 ${resolvedList.filter((x) => x.poiId).length}/${resolvedList.length} 个真实 poiId）`,
          timestamp: new Date().toISOString(),
        },
        rawSummary: '已通过高德 MCP Server 2.0 生成可唤起高德 App 的专属出摊地图与路线。',
      };
    }
    throw new Error('MCP 2.0 返回未含链接');
  } catch (mcp2Err) {
    // 2. 若 MCP 2.0 未返回有效外链且具备真实 poiId，尝试千舆 MCP personal_map（返回 schemaUrl + 官方 qrCodeUrl）
    if (allHavePoiId) {
      try {
        const { text } = await callAmapMcpTool(
          'personal_map',
          {
            orgName,
            sceneType: 1,
            lineList,
          },
          qianyuUrl
        );
        const { schemaUrl, qrCodeUrl } = extractUrls(text);
        if (schemaUrl || qrCodeUrl) {
          const finalUrl = schemaUrl || routeNaviUrl;
          const isNative = finalUrl.startsWith('amapuri://') || finalUrl.startsWith('iosamap://');
          return {
            title: orgName,
            source: 'mcp_live',
            mapUrl: isNative ? routeNaviUrl : finalUrl,
            mobileSchemeUrl: isNative ? finalUrl : undefined,
            qrCodeUrl,
            stopLinks,
            routeNaviUrl,
            telemetry: {
              id: makeTelemetryId('mcp-map'),
              service: 'mcp_personal_map',
              label: '千舆 MCP personal_map',
              status: 'live',
              latencyMs: Date.now() - started,
              detail: '千舆 MCP 成功生成专属地图与官方二维码',
              timestamp: new Date().toISOString(),
            },
            rawSummary: '已通过高德千舆 MCP personal_map 生成官方可分享专属地图与二维码。',
          };
        }
      } catch {
        // fall through to URI fallback
      }
    }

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
        detail: `已回退高德官方 URI 多点导航（${(mcp2Err as Error).message}）`,
        timestamp: new Date().toISOString(),
      },
      rawSummary: '已按真实高德坐标生成官方多途经点驾车导航链接，扫码直达高德 App。',
    };
  }
}
