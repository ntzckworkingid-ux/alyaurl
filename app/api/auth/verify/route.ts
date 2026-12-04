import { NextRequest, NextResponse } from 'next/server';
import {
  buildCorsHeaders,
  checkRateLimit,
  extractApiKey,
  getClientIp,
  isAuthEnforced,
  timingSafeSecretMatch,
} from '@/lib/security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req);
  const ip = getClientIp(req);
  const rate = checkRateLimit(`auth:${ip}`, 10, 60_000);

  if (!rate.allowed) {
    return NextResponse.json(
      {
        status: false,
        error: 'Terlalu banyak percobaan verifikasi. Coba lagi beberapa saat.',
      },
      {
        status: 429,
        headers: {
          ...cors,
          'Retry-After': String(rate.retryAfterSec),
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  if (!isAuthEnforced()) {
    return NextResponse.json(
      { status: true, authRequired: false },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  let providedKey = extractApiKey(req);
  if (!providedKey) {
    try {
      const body = (await req.json()) as { apiKey?: unknown };
      if (typeof body?.apiKey === 'string') {
        providedKey = body.apiKey.trim();
      }
    } catch {
      providedKey = null;
    }
  }

  const expected = process.env.API_SECRET_KEY?.trim() || '';
  if (!providedKey || !timingSafeSecretMatch(providedKey, expected)) {
    return NextResponse.json(
      { status: false, error: 'Kunci akses tidak sesuai.' },
      { status: 401, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    { status: true, authRequired: true },
    { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
  );
}
