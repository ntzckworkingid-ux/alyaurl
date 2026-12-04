import { NextRequest, NextResponse } from 'next/server';
import { getMediaSpec, OBJECT_KEY_PATTERN } from '@/lib/media-policy';
import { readLocalMediaFile } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ key: string }> }
) {
  const { key } = await context.params;
  if (!key || !OBJECT_KEY_PATTERN.test(key)) {
    return NextResponse.json(
      { status: false, error: 'Media tidak ditemukan.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const file = await readLocalMediaFile(key);
  if (!file) {
    return NextResponse.json(
      { status: false, error: 'Media tidak ditemukan atau telah kedaluwarsa.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const spec = getMediaSpec(file.contentType);
  const disposition = spec?.inlineSafe
    ? `inline; filename="${key}"`
    : `attachment; filename="${key}"`;

  return new NextResponse(new Uint8Array(file.buffer), {
    status: 200,
    headers: {
      'Content-Type': file.contentType,
      'Content-Length': String(file.size),
      'Content-Disposition': disposition,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
