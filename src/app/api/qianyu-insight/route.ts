import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { fetchQianyuSpotInsight } from '@/lib/amap/qianyuClient';
import { BusinessProfile, CandidateSpot } from '@/types/popup';

const Schema = z.object({
  spot: z.any(),
  businessType: z
    .enum(['coffee_truck', 'trunk_market', 'brand_popup', 'night_food', 'custom'])
    .default('coffee_truck'),
  customProfile: z.any().optional(),
  dayType: z.enum(['workday', 'holiday']).optional().default('workday'),
  includeIsochrone: z.boolean().optional().default(false),
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = Schema.safeParse(json);
    if (!parsed.success || !parsed.data.spot?.id) {
      return NextResponse.json({ error: 'Invalid spot payload' }, { status: 400 });
    }

    const insight = await fetchQianyuSpotInsight(
      parsed.data.spot as CandidateSpot,
      parsed.data.businessType,
      {
        includeIsochrone: parsed.data.includeIsochrone,
        dayType: parsed.data.dayType,
        customProfile: parsed.data.customProfile as BusinessProfile | undefined,
      }
    );
    return NextResponse.json(insight);
  } catch (err) {
    return NextResponse.json(
      { error: 'Failed to fetch Qianyu insight', message: (err as Error).message },
      { status: 500 }
    );
  }
}
