import { NextRequest, NextResponse } from 'next/server';

// 仅允许高德 JS API 2.0 所需的路径前缀，防止开放式 SSRF 代理
const ALLOWED_PREFIXES = [
  'v3/',
  'v4/',
  'v5/',
  'maps/',
  'config/',
];

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  const { path = [] } = await context.params;
  const subPath = path.join('/');

  if (!ALLOWED_PREFIXES.some((prefix) => subPath.startsWith(prefix))) {
    return NextResponse.json({ error: 'Disallowed AMap proxy path' }, { status: 403 });
  }

  const securityCode = (process.env.AMAP_JS_SECURITY_CODE || '').trim();
  // 高德 JS API 2.0 官方反代分流规范：自定义样式与海外矢量瓦片须转发至对应上游
  const upstreamBase = subPath.startsWith('v4/map/styles')
    ? 'https://webapi.amap.com'
    : subPath.startsWith('v3/vectormap')
      ? 'https://fmap01.amap.com'
      : 'https://restapi.amap.com';
  const targetUrl = new URL(`${upstreamBase}/${subPath}`);

  req.nextUrl.searchParams.forEach((value, key) => {
    targetUrl.searchParams.append(key, value);
  });

  if (securityCode) {
    targetUrl.searchParams.set('jscode', securityCode);
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: { Accept: req.headers.get('accept') || '*/*' },
      cache: 'no-store',
    });

    const body = await upstream.arrayBuffer();
    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
        'Cache-Control': 'private, max-age=30',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'AMap proxy upstream failed', detail: (err as Error).message },
      { status: 502 }
    );
  }
}
