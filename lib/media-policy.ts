export type MediaCategory = 'image' | 'video' | 'audio' | 'document';

export interface AllowedMimeSpec {
  ext: string;
  category: MediaCategory;
  label: string;
  inlineSafe: boolean;
}

export const ALLOWED_MEDIA_TYPES: Record<string, AllowedMimeSpec> = {
  'image/jpeg': { ext: '.jpg', category: 'image', label: 'JPEG', inlineSafe: true },
  'image/png': { ext: '.png', category: 'image', label: 'PNG', inlineSafe: true },
  'image/webp': { ext: '.webp', category: 'image', label: 'WebP', inlineSafe: true },
  'image/gif': { ext: '.gif', category: 'image', label: 'GIF', inlineSafe: true },
  'image/avif': { ext: '.avif', category: 'image', label: 'AVIF', inlineSafe: true },
  'video/mp4': { ext: '.mp4', category: 'video', label: 'MP4', inlineSafe: true },
  'video/webm': { ext: '.webm', category: 'video', label: 'WebM', inlineSafe: true },
  'video/quicktime': { ext: '.mov', category: 'video', label: 'MOV', inlineSafe: true },
  'audio/mpeg': { ext: '.mp3', category: 'audio', label: 'MP3', inlineSafe: true },
  'audio/ogg': { ext: '.ogg', category: 'audio', label: 'OGG', inlineSafe: true },
  'audio/mp4': { ext: '.m4a', category: 'audio', label: 'M4A', inlineSafe: true },
  'audio/wav': { ext: '.wav', category: 'audio', label: 'WAV', inlineSafe: true },
  'audio/webm': { ext: '.weba', category: 'audio', label: 'WebA', inlineSafe: true },
  'application/pdf': { ext: '.pdf', category: 'document', label: 'PDF', inlineSafe: false },
  'application/zip': { ext: '.zip', category: 'document', label: 'ZIP', inlineSafe: false },
};

export const EXTENSION_TO_MIME: Record<string, string> = Object.entries(
  ALLOWED_MEDIA_TYPES
).reduce<Record<string, string>>((acc, [mime, spec]) => {
  acc[spec.ext] = mime;
  return acc;
}, { '.jpeg': 'image/jpeg' });

export const ACCEPT_ATTRIBUTE = Object.keys(ALLOWED_MEDIA_TYPES).join(',');

export const OBJECT_KEY_PATTERN = /^[a-f0-9]{12}\.[a-z0-9]{2,5}$/;

export function normalizeMimeType(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.split(';')[0].trim().toLowerCase();
}

export function sanitizeDisplayFilename(raw: unknown): string {
  if (typeof raw !== 'string') return 'berkas';
  const base = raw.replace(/^.*[/\\]/, '');
  const cleaned = base.replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '').trim();
  return (cleaned || 'berkas').slice(0, 180);
}

export function getMediaSpec(mimeType: string): AllowedMimeSpec | null {
  const normalized = normalizeMimeType(mimeType);
  return ALLOWED_MEDIA_TYPES[normalized] ?? null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1).replace('.', ',')} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2).replace('.', ',')} MB`;
}
