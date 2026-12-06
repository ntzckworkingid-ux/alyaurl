import { NextRequest, NextResponse } from 'next/server';
import { getMediaSpec, normalizeMimeType, OBJECT_KEY_PATTERN } from '@/lib/media-policy';
import {
  buildCorsHeaders,
  checkRateLimit,
  getClientIp,
  getMaxFileMb,
  verifyAndConsumeUploadSignature,
  verifyMagicBytes,
} from '@/lib/security';
import { isR2Configured, saveLocalMediaFile, uploadBufferToR2 } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function PUT(req: NextRequest) {
  const cors = buildCorsHeaders(req);
  const ip = getClientIp(req);
  const rate = checkRateLimit(`upload-put:${ip}`);

  if (!rate.allowed) {
    return NextResponse.json(
      { status: false, error: 'Batas unggah sementara tercapai. Coba lagi nanti.' },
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

  const url = req.nextUrl;
  const key = url.searchParams.get('key') || '';
  const contentType = normalizeMimeType(url.searchParams.get('ct'));
  const maxSize = Number(url.searchParams.get('max'));
  const exp = Number(url.searchParams.get('exp'));
  const nonce = url.searchParams.get('nonce') || '';
  const sig = url.searchParams.get('sig') || '';

  if (!OBJECT_KEY_PATTERN.test(key)) {
    return NextResponse.json(
      { status: false, error: 'Parameter kunci berkas tidak valid.' },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const spec = getMediaSpec(contentType);
  if (!spec) {
    return NextResponse.json(
      { status: false, error: 'Jenis berkas tidak diizinkan.' },
      { status: 415, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const serverMaxBytes = getMaxFileMb() * 1024 * 1024;
  if (!Number.isFinite(maxSize) || maxSize <= 0 || maxSize > serverMaxBytes) {
    return NextResponse.json(
      { status: false, error: 'Batas ukuran unggah tidak valid.' },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const verified = verifyAndConsumeUploadSignature(
    { key, contentType, maxSize, exp, nonce },
    sig
  );
  if (!verified.valid) {
    return NextResponse.json(
      { status: false, error: verified.reason || 'Tautan unggah tidak sah.' },
      { status: 403, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const bodyStream = req.body;
  if (!bodyStream) {
    return NextResponse.json(
      { status: false, error: 'Isi berkas kosong.' },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const reader = bodyStream.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxSize || totalBytes > serverMaxBytes) {
        await reader.cancel();
        return NextResponse.json(
          { status: false, error: 'Ukuran berkas melebihi izin unggah yang dideklarasikan.' },
          { status: 413, headers: { ...cors, 'Cache-Control': 'no-store' } }
        );
      }
      chunks.push(value);
    }
  } catch (err) {
    console.error('[UPLOAD STREAM ERROR]', err);
    return NextResponse.json(
      { status: false, error: 'Gagal membaca data berkas.' },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  if (totalBytes === 0) {
    return NextResponse.json(
      { status: false, error: 'Berkas tidak boleh kosong.' },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const buffer = Buffer.concat(chunks, totalBytes);

  if (!verifyMagicBytes(buffer, contentType)) {
    return NextResponse.json(
      {
        status: false,
        error:
          'Isi berkas tidak cocok dengan format yang dideklarasikan. Unggahan dibatalkan demi keamanan.',
      },
      { status: 415, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  try {
    if (isR2Configured()) {
      await uploadBufferToR2(key, buffer, contentType);
    } else {
      await saveLocalMediaFile(key, buffer, contentType);
    }
    return NextResponse.json(
      { status: true, key, size: totalBytes, content_type: contentType },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[UPLOAD SAVE ERROR]', err);
    return NextResponse.json(
      { status: false, error: 'Gagal menyimpan berkas media.' },
      { status: 500, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }
}
