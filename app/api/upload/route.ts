import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  getMediaSpec,
  normalizeMimeType,
  sanitizeDisplayFilename,
} from '@/lib/media-policy';
import {
  authorizeUploadRequest,
  buildCorsHeaders,
  checkRateLimit,
  getClientIp,
  getMaxFileMb,
  getRequestOrigin,
} from '@/lib/security';
import { createSignedUploadTarget } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req);
  const ip = getClientIp(req);
  const rate = checkRateLimit(`upload-init:${ip}`);

  if (!rate.allowed) {
    return NextResponse.json(
      {
        status: false,
        error: 'Batas permintaan unggah terlampaui. Tunggu sejenak lalu coba lagi.',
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

  const auth = authorizeUploadRequest(req);
  if (!auth.authorized) {
    return NextResponse.json(
      {
        status: false,
        error: auth.reason || 'Akses ditolak.',
      },
      {
        status: 401,
        headers: { ...cors, 'Cache-Control': 'no-store' },
      }
    );
  }

  let body: Record<string, unknown>;
  try {
    const raw = await req.json();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Invalid JSON object');
    }
    body = raw as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        status: false,
        error: 'Format permintaan tidak valid. Kirim objek JSON yang benar.',
      },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const contentType = normalizeMimeType(body.contentType);
  const spec = getMediaSpec(contentType);
  if (!spec) {
    return NextResponse.json(
      {
        status: false,
        error:
          'Jenis berkas tidak didukung demi keamanan. Gunakan gambar (JPEG, PNG, WebP, GIF, AVIF), video (MP4, WebM, MOV), audio (MP3, OGG, M4A, WAV), PDF, atau ZIP.',
      },
      { status: 415, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const size = Number(body.size);
  const maxFileMb = getMaxFileMb();
  const maxBytes = maxFileMb * 1024 * 1024;

  if (!Number.isFinite(size) || size <= 0 || !Number.isInteger(size)) {
    return NextResponse.json(
      {
        status: false,
        error: 'Ukuran berkas harus berupa bilangan bulat positif dalam byte.',
      },
      { status: 400, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  if (size > maxBytes) {
    return NextResponse.json(
      {
        status: false,
        error: `Ukuran berkas melebihi batas maksimal ${maxFileMb} MB.`,
      },
      { status: 413, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }

  const displayFilename = sanitizeDisplayFilename(body.filename);
  const shortId = crypto.randomBytes(6).toString('hex');
  const objectKey = `${shortId}${spec.ext}`;

  try {
    const target = await createSignedUploadTarget({
      objectKey,
      contentType,
      size,
      requestOrigin: getRequestOrigin(req),
    });

    return NextResponse.json(
      {
        status: true,
        key: objectKey,
        filename: displayFilename,
        content_type: contentType,
        size,
        expires_in: target.expiresIn,
        storage_mode: target.storageMode,
        upload_url: target.uploadUrl,
        result_url: target.resultUrl,
      },
      {
        status: 200,
        headers: {
          ...cors,
          'Cache-Control': 'no-store',
          'X-RateLimit-Remaining': String(rate.remaining),
        },
      }
    );
  } catch (err) {
    console.error('[UPLOAD INIT ERROR]', err);
    return NextResponse.json(
      {
        status: false,
        error: 'Gagal menyiapkan tautan unggah. Periksa konfigurasi penyimpanan.',
      },
      { status: 500, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  }
}
