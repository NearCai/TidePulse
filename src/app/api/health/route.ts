import { NextResponse } from 'next/server';
import { HealthStatus } from '@/types/popup';

export const dynamic = 'force-dynamic';

export async function GET() {
  const jsPublicKey = (process.env.NEXT_PUBLIC_AMAP_JS_KEY || '').trim();
  const status: HealthStatus = {
    amapWebService: Boolean((process.env.AMAP_WEB_SERVICE_KEY || '').trim()),
    amapJsKey: Boolean(jsPublicKey),
    amapJsPublicKey: jsPublicKey || undefined,
    amapJsSecurity: Boolean((process.env.AMAP_JS_SECURITY_CODE || '').trim()),
    qianyuMcp: Boolean((process.env.AMAP_WEB_SERVICE_KEY || '').trim()),
    llmCopilot: Boolean((process.env.LLM_API_KEY || '').trim()),
    llmModel: (process.env.LLM_MODEL || 'deepseek-chat').trim(),
    qianyuUrl: (process.env.QIANYU_MCP_URL || 'https://aicloud.amap.com/rest/api/qianyu/mcp').trim(),
  };

  return NextResponse.json(status);
}
