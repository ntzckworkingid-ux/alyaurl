import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

const globalStore = globalThis as typeof globalThis & {
  __alyaSigningSecret?: Buffer;
  __alyaRateLimits?: Map<string, number[]>;
  __alyaUsedNonces?: Map<string, number>;
};

function getSigningSecret(): Buffer {
  const envSecret = process.env.UPLOAD_SIGNING_SECRET || process.env.API_SECRET_KEY;
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  if (!globalStore.__alyaSigningSecret) {
    globalStore.__alyaSigningSecret = crypto.randomBytes(32);
  }
  return globalStore.__alyaSigningSecret;
}

export function getMaxFileMb(): number {
  const parsed = Number(process.env.MAX_FILE_MB);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 500) {
    return Math.floor(parsed);
  }
  return 50;
}

export function getRateLimitMax(): number {
  const parsed = Number(process.env.RATE_LIMIT_MAX);
  if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 1000) {
    return Math.floor(parsed);
  }
  return 30;
}

export function isAuthEnforced(): boolean {
  return Boolean(process.env.API_SECRET_KEY && process.env.API_SECRET_KEY.trim().length > 0);
}

export function timingSafeSecretMatch(provided: string, expected: string): boolean {
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

export function extractApiKey(req: NextRequest): string | null {
  const direct = req.headers.get('x-api-key');
  if (direct && direct.trim()) return direct.trim();
  const auth = req.headers.get('authorization');
  if (auth && /^Bearer\s+/i.test(auth)) {
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    if (token) return token;
  }
  return null;
}

export function getRequestOrigin(req: NextRequest): string {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http';
  const host =
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    req.headers.get('host')?.trim() ||
    'localhost:3000';
  return `${proto}://${host}`;
}

export function isSameOriginRequest(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const expectedHost =
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    req.headers.get('host')?.trim() ||
    '';

  if (!expectedHost) return false;

  if (origin) {
    try {
      return new URL(origin).host === expectedHost;
    } catch {
      return false;
    }
  }

  if (referer) {
    try {
      return new URL(referer).host === expectedHost;
    } catch {
      return false;
    }
  }

  return false;
}

export function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization, X-Requested-With',
    Vary: 'Origin',
  };

  const requestOrigin = req.headers.get('origin');
  if (!requestOrigin) return headers;

  const allowedList = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (isSameOriginRequest(req) || allowedList.includes(requestOrigin)) {
    headers['Access-Control-Allow-Origin'] = requestOrigin;
  }

  return headers;
}

export interface AuthResult {
  authorized: boolean;
  reason?: string;
}

export function authorizeUploadRequest(req: NextRequest): AuthResult {
  const serverKey = process.env.API_SECRET_KEY?.trim();

  if (serverKey) {
    const clientKey = extractApiKey(req);
    if (!clientKey || !timingSafeSecretMatch(clientKey, serverKey)) {
      return {
        authorized: false,
        reason: 'Kunci akses tidak valid atau belum disertakan.',
      };
    }
    return { authorized: true };
  }

  // When API_SECRET_KEY is not yet configured (preview mode),
  // restrict uploads strictly to same-origin requests.
  if (isSameOriginRequest(req)) {
    return { authorized: true };
  }

  return {
    authorized: false,
    reason: 'Permintaan lintas domain memerlukan API_SECRET_KEY yang terkonfigurasi.',
  };
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || 'local';
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function checkRateLimit(bucketKey: string, limit = getRateLimitMax(), windowMs = 60_000): RateLimitResult {
  if (!globalStore.__alyaRateLimits) {
    globalStore.__alyaRateLimits = new Map();
  }
  const store = globalStore.__alyaRateLimits;
  const now = Date.now();
  const cutoff = now - windowMs;

  if (store.size > 5000) {
    for (const [k, timestamps] of store.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) store.delete(k);
      else store.set(k, fresh);
    }
  }

  const existing = (store.get(bucketKey) || []).filter((t) => t > cutoff);
  if (existing.length >= limit) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    store.set(bucketKey, existing);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  existing.push(now);
  store.set(bucketKey, existing);
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.length),
    retryAfterSec: 0,
  };
}

export interface SignedUploadParams {
  key: string;
  contentType: string;
  maxSize: number;
  exp: number;
  nonce: string;
}

export function createUploadSignature(params: SignedUploadParams): string {
  const payload = `${params.nonce}|${params.key}|${params.contentType}|${params.maxSize}|${params.exp}`;
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
}

export function verifyAndConsumeUploadSignature(
  params: SignedUploadParams,
  signature: string
): { valid: boolean; reason?: string } {
  if (!signature || typeof signature !== 'string') {
    return { valid: false, reason: 'Tanda tangan unggah tidak ditemukan.' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(params.exp) || params.exp < nowSec) {
    return { valid: false, reason: 'Tautan unggah sementara telah kedaluwarsa.' };
  }

  const expected = createUploadSignature(params);
  if (!timingSafeSecretMatch(signature, expected)) {
    return { valid: false, reason: 'Tanda tangan unggah tidak valid.' };
  }

  if (!globalStore.__alyaUsedNonces) {
    globalStore.__alyaUsedNonces = new Map();
  }
  const used = globalStore.__alyaUsedNonces;

  for (const [n, exp] of used.entries()) {
    if (exp < nowSec) used.delete(n);
  }

  if (used.has(params.nonce)) {
    return { valid: false, reason: 'Tautan unggah sementara sudah pernah digunakan.' };
  }

  used.set(params.nonce, params.exp);
  return { valid: true };
}

function startsWithBytes(buf: Uint8Array, signature: number[], offset = 0): boolean {
  if (buf.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (buf[offset + i] !== signature[i]) return false;
  }
  return true;
}

function matchesAscii(buf: Uint8Array, text: string, offset = 0): boolean {
  if (buf.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (buf[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

export function verifyMagicBytes(buffer: Uint8Array, mimeType: string): boolean {
  if (buffer.length < 4) return false;

  switch (mimeType) {
    case 'image/jpeg':
      return startsWithBytes(buffer, [0xff, 0xd8, 0xff]);
    case 'image/png':
      return startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/gif':
      return matchesAscii(buffer, 'GIF87a') || matchesAscii(buffer, 'GIF89a');
    case 'image/webp':
      return matchesAscii(buffer, 'RIFF', 0) && matchesAscii(buffer, 'WEBP', 8);
    case 'image/avif':
      return (
        matchesAscii(buffer, 'ftyp', 4) &&
        (matchesAscii(buffer, 'avif', 8) ||
          matchesAscii(buffer, 'avis', 8) ||
          matchesAscii(buffer, 'mif1', 8))
      );
    case 'video/mp4':
    case 'audio/mp4':
      return matchesAscii(buffer, 'ftyp', 4);
    case 'video/quicktime':
      return (
        matchesAscii(buffer, 'ftyp', 4) ||
        matchesAscii(buffer, 'moov', 4) ||
        matchesAscii(buffer, 'wide', 4) ||
        matchesAscii(buffer, 'mdat', 4)
      );
    case 'video/webm':
    case 'audio/webm':
      return startsWithBytes(buffer, [0x1a, 0x45, 0xdf, 0xa3]);
    case 'audio/mpeg':
      return (
        matchesAscii(buffer, 'ID3', 0) ||
        (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
      );
    case 'audio/ogg':
      return matchesAscii(buffer, 'OggS', 0);
    case 'audio/wav':
      return matchesAscii(buffer, 'RIFF', 0) && matchesAscii(buffer, 'WAVE', 8);
    case 'application/pdf':
      return matchesAscii(buffer, '%PDF-', 0);
    case 'application/zip':
      return (
        startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWithBytes(buffer, [0x50, 0x4b, 0x05, 0x06]) ||
        startsWithBytes(buffer, [0x50, 0x4b, 0x07, 0x08])
      );
    default:
      return false;
  }
}
