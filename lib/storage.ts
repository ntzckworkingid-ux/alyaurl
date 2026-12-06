import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { EXTENSION_TO_MIME, OBJECT_KEY_PATTERN } from '@/lib/media-policy';
import { createUploadSignature } from '@/lib/security';

const STORAGE_DIR = path.resolve(os.tmpdir(), 'alya-media-uploads');

export interface StoredFileMeta {
  key: string;
  contentType: string;
  size: number;
  createdAt: number;
}

const globalStorage = globalThis as typeof globalThis & {
  __alyaR2Client?: S3Client;
  __alyaFileMeta?: Map<string, StoredFileMeta>;
};

export function isR2Configured(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim()
  );
}

function getR2Client(): S3Client {
  if (!globalStorage.__alyaR2Client) {
    globalStorage.__alyaR2Client = new S3Client({
      region: 'auto',
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return globalStorage.__alyaR2Client;
}

function resolveConfinedPath(key: string): string {
  if (!OBJECT_KEY_PATTERN.test(key)) {
    throw new Error('Kunci objek tidak valid.');
  }
  const resolved = path.resolve(STORAGE_DIR, key);
  if (!resolved.startsWith(STORAGE_DIR + path.sep)) {
    throw new Error('Akses jalur berkas ditolak.');
  }
  return resolved;
}

const SERVER_RELAY_MAX_BYTES = 4 * 1024 * 1024;

function buildSignedPutPath(options: {
  objectKey: string;
  contentType: string;
  size: number;
  expiresIn: number;
}): string {
  const exp = Math.floor(Date.now() / 1000) + options.expiresIn;
  const nonce = crypto.randomBytes(12).toString('hex');
  const sig = createUploadSignature({
    key: options.objectKey,
    contentType: options.contentType,
    maxSize: options.size,
    exp,
    nonce,
  });

  const query = new URLSearchParams({
    key: options.objectKey,
    ct: options.contentType,
    max: String(options.size),
    exp: String(exp),
    nonce,
    sig,
  });

  return `/api/upload/put?${query.toString()}`;
}

function normalizePublicCdnBase(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  // Clean accidental Markdown link format such as [https://cdn.example.com](https://cdn.example.com)
  const mdMatch = trimmed.match(/^\[[^\]]*\]\((https?:\/\/[^)\s]+)\)$/i);
  const candidate = (mdMatch ? mdMatch[1] : trimmed)
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export async function createSignedUploadTarget(options: {
  objectKey: string;
  contentType: string;
  size: number;
  requestOrigin: string;
}): Promise<{
  uploadUrl: string;
  uploadPath?: string;
  fallbackUploadPath?: string;
  resultUrl: string;
  expiresIn: number;
  storageMode: 'r2' | 'local';
}> {
  const expiresIn = 120;

  if (isR2Configured()) {
    const client = getR2Client();
    const command = new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: options.objectKey,
      ContentType: options.contentType,
    });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn });
    const publicBase = normalizePublicCdnBase(process.env.PUBLIC_CDN_URL);
    const resultUrl = publicBase
      ? `${publicBase}/${options.objectKey}`
      : `${options.requestOrigin}/m/${options.objectKey}`;

    const fallbackUploadPath =
      options.size <= SERVER_RELAY_MAX_BYTES
        ? buildSignedPutPath({
            objectKey: options.objectKey,
            contentType: options.contentType,
            size: options.size,
            expiresIn,
          })
        : undefined;

    return {
      uploadUrl,
      fallbackUploadPath,
      resultUrl,
      expiresIn,
      storageMode: 'r2',
    };
  }

  // Signed temporary local storage target (works seamlessly in preview and Vercel /tmp)
  const uploadPath = buildSignedPutPath({
    objectKey: options.objectKey,
    contentType: options.contentType,
    size: options.size,
    expiresIn,
  });

  return {
    uploadUrl: `${options.requestOrigin}${uploadPath}`,
    uploadPath,
    resultUrl: `${options.requestOrigin}/m/${options.objectKey}`,
    expiresIn,
    storageMode: 'local',
  };
}

export async function uploadBufferToR2(
  key: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  if (!OBJECT_KEY_PATTERN.test(key)) {
    throw new Error('Kunci objek tidak valid.');
  }
  const client = getR2Client();
  await client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      ContentLength: buffer.byteLength,
    })
  );
}

export async function saveLocalMediaFile(
  key: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  await fs.mkdir(STORAGE_DIR, { recursive: true });
  const targetPath = resolveConfinedPath(key);
  await fs.writeFile(targetPath, buffer);

  if (!globalStorage.__alyaFileMeta) {
    globalStorage.__alyaFileMeta = new Map();
  }
  globalStorage.__alyaFileMeta.set(key, {
    key,
    contentType,
    size: buffer.byteLength,
    createdAt: Date.now(),
  });
}

export async function readLocalMediaFile(
  key: string
): Promise<{ buffer: Buffer; contentType: string; size: number } | null> {
  if (!OBJECT_KEY_PATTERN.test(key)) return null;
  const targetPath = resolveConfinedPath(key);

  try {
    const buffer = await fs.readFile(targetPath);
    const meta = globalStorage.__alyaFileMeta?.get(key);
    const ext = path.extname(key).toLowerCase();
    const contentType = meta?.contentType || EXTENSION_TO_MIME[ext] || 'application/octet-stream';
    return {
      buffer,
      contentType,
      size: buffer.byteLength,
    };
  } catch {
    return null;
  }
}
