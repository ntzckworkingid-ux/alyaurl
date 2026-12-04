import { NextResponse } from 'next/server';
import { ALLOWED_MEDIA_TYPES } from '@/lib/media-policy';
import { getMaxFileMb, getRateLimitMax, isAuthEnforced } from '@/lib/security';
import { isR2Configured } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      status: true,
      authRequired: isAuthEnforced(),
      storageMode: isR2Configured() ? 'r2' : 'local',
      maxFileMb: getMaxFileMb(),
      rateLimitPerMin: getRateLimitMax(),
      allowedTypes: Object.keys(ALLOWED_MEDIA_TYPES),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
