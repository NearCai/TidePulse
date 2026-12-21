import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createPersonalMap } from '@/lib/amap/mcpClient';
import { ScheduledStop } from '@/types/popup';

const Schema = z.object({
  orgName: z.string().min(1).max(80).default('逐潮 · 今日出摊路线'),
  stops: z.array(z.any()).min(1).max(6),
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = Schema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    }

    const result = await createPersonalMap(
      parsed.data.orgName,
      parsed.data.stops as ScheduledStop[]
    );
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: 'Failed to create personal map', message: (err as Error).message },
      { status: 500 }
    );
  }
}
