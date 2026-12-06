'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ACCEPT_ATTRIBUTE,
  formatFileSize,
  getMediaSpec,
  type MediaCategory,
} from '@/lib/media-policy';

interface HealthInfo {
  storageMode: 'r2' | 'local';
  maxFileMb: number;
}

interface UploadedMedia {
  id: string;
  key: string;
  filename: string;
  contentType: string;
  category: MediaCategory;
  label: string;
  size: number;
  url: string;
  uploadedAt: string;
  previewBroken?: boolean;
}

interface UploadTask {
  id: string;
  filename: string;
  size: number;
  progress: number;
  state: 'uploading' | 'error';
  error?: string;
}

type FilterOption = 'all' | MediaCategory;

const FILTER_LABELS: { id: FilterOption; label: string }[] = [
  { id: 'all', label: 'Semua' },
  { id: 'image', label: 'Gambar' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'document', label: 'Dokumen' },
];

function categoryIconClass(category: MediaCategory, contentType: string): string {
  if (category === 'image') return 'fa-regular fa-image';
  if (category === 'video') return 'fa-solid fa-film';
  if (category === 'audio') return 'fa-solid fa-music';
  if (contentType === 'application/pdf') return 'fa-regular fa-file-pdf';
  return 'fa-regular fa-file-zipper';
}

function formatClockTime(date: Date): string {
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

class UploadNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadNetworkError';
  }
}

function uploadBinaryWithProgress(
  uploadUrl: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
        return;
      }
      let message = `Gagal mengirim berkas ke penyimpanan (HTTP ${xhr.status}).`;
      try {
        const parsed = JSON.parse(xhr.responseText) as { error?: string };
        if (parsed?.error) message = parsed.error;
      } catch {
        // Keep generic message for non-JSON error responses (e.g., R2 XML)
      }
      reject(new Error(message));
    };

    xhr.onerror = () => {
      reject(
        new UploadNetworkError(
          'Koneksi ke penyimpanan terputus atau diblokir oleh pengaturan CORS bucket.'
        )
      );
    };

    xhr.send(file);
  });
}

export function MediaUploader() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [health, setHealth] = useState<HealthInfo>({
    storageMode: 'local',
    maxFileMb: 50,
  });

  const [isDragging, setIsDragging] = useState(false);
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [items, setItems] = useState<UploadedMedia[]>([]);
  const [latestItem, setLatestItem] = useState<UploadedMedia | null>(null);
  const [filter, setFilter] = useState<FilterOption>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<UploadedMedia | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setHealth({
          storageMode: data.storageMode === 'r2' ? 'r2' : 'local',
          maxFileMb: Number(data.maxFileMb) || 50,
        });
      })
      .catch(() => {
        // Keep sensible defaults if health probe is temporarily unavailable
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onOpenPicker = () => {
      fileInputRef.current?.click();
    };
    window.addEventListener('alya:open-picker', onOpenPicker);
    return () => window.removeEventListener('alya:open-picker', onOpenPicker);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightboxItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const processFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const selected = Array.from(fileList);
      if (selected.length === 0) return;

      setNotice(null);
      const maxBytes = health.maxFileMb * 1024 * 1024;

      for (const file of selected) {
        const taskId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const spec = getMediaSpec(file.type);

        if (!spec) {
          setTasks((prev) => [
            {
              id: taskId,
              filename: file.name,
              size: file.size,
              progress: 0,
              state: 'error',
              error: 'Format berkas ini tidak didukung demi keamanan.',
            },
            ...prev,
          ]);
          continue;
        }

        if (file.size <= 0 || file.size > maxBytes) {
          setTasks((prev) => [
            {
              id: taskId,
              filename: file.name,
              size: file.size,
              progress: 0,
              state: 'error',
              error: `Ukuran berkas melebihi batas maksimal ${health.maxFileMb} MB.`,
            },
            ...prev,
          ]);
          continue;
        }

        setTasks((prev) => [
          {
            id: taskId,
            filename: file.name,
            size: file.size,
            progress: 8,
            state: 'uploading',
          },
          ...prev,
        ]);

        try {
          const initRes = await fetch('/api/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'AlyaMediaWeb',
            },
            body: JSON.stringify({
              filename: file.name,
              contentType: file.type,
              size: file.size,
            }),
          });

          const initData = (await initRes.json()) as {
            status?: boolean;
            key?: string;
            upload_url?: string;
            upload_path?: string;
            fallback_upload_path?: string;
            result_url?: string;
            storage_mode?: 'r2' | 'local';
            error?: string;
          };

          if (!initRes.ok || !initData.status || !initData.upload_url || !initData.result_url) {
            throw new Error(initData.error || 'Gagal menyiapkan ruang unggah.');
          }

          const updateProgress = (percent: number) => {
            setTasks((prev) =>
              prev.map((t) =>
                t.id === taskId ? { ...t, progress: Math.max(12, percent) } : t
              )
            );
          };

          const primaryTarget = initData.upload_path || initData.upload_url;
          try {
            await uploadBinaryWithProgress(primaryTarget, file, updateProgress);
          } catch (uploadErr) {
            if (
              uploadErr instanceof UploadNetworkError &&
              initData.fallback_upload_path
            ) {
              // Seamless same-origin server relay when browser CORS on R2 is not configured yet
              await uploadBinaryWithProgress(
                initData.fallback_upload_path,
                file,
                updateProgress
              );
            } else if (
              uploadErr instanceof UploadNetworkError &&
              initData.storage_mode === 'r2'
            ) {
              throw new Error(
                'Unggahan langsung ke R2 diblokir CORS. Aktifkan izin method PUT pada CORS bucket Cloudflare R2 Anda untuk berkas di atas 4 MB.'
              );
            } else {
              throw uploadErr;
            }
          }

          const resolvedResultUrl =
            initData.storage_mode === 'local' && initData.key && typeof window !== 'undefined'
              ? `${window.location.origin}/m/${initData.key}`
              : initData.result_url;

          const uploaded: UploadedMedia = {
            id: taskId,
            key: initData.key || taskId,
            filename: file.name,
            contentType: file.type,
            category: spec.category,
            label: spec.label,
            size: file.size,
            url: resolvedResultUrl,
            uploadedAt: formatClockTime(new Date()),
          };

          setItems((prev) => [uploaded, ...prev]);
          setLatestItem(uploaded);
          setTasks((prev) => prev.filter((t) => t.id !== taskId));
          showToast('Media berhasil diunggah.');
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Unggahan tidak dapat diproses.';
          setTasks((prev) =>
            prev.map((t) =>
              t.id === taskId
                ? { ...t, state: 'error', progress: 0, error: message }
                : t
            )
          );
        }
      }
    },
    [health.maxFileMb, showToast]
  );

  // Support pasting images directly from clipboard
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const clipboardFiles = event.clipboardData?.files;
      if (clipboardFiles && clipboardFiles.length > 0) {
        event.preventDefault();
        void processFiles(clipboardFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [processFiles]);

  async function handleCopyUrl(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      showToast('Tautan disalin ke papan klip.');
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 2000);
    } catch {
      setNotice('Gagal menyalin tautan secara otomatis. Salin tautan secara manual.');
    }
  }

  function handleRemoveItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
    setLatestItem((current) => (current?.id === id ? null : current));
    setLightboxItem((current) => (current?.id === id ? null : current));
  }

  function markPreviewBroken(id: string) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, previewBroken: true } : item
      )
    );
  }

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((item) => item.category === filter);
  }, [filter, items]);

  return (
    <div className="flex-1">
      {/* Main Upload Stage */}
      <section id="unggah" className="max-w-[1160px] mx-auto px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left Editorial Introduction */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-8 animate-alya-enter">
            <div className="space-y-5">
              <p className="text-sm font-medium text-[#1D4ED8]">
                Penyimpanan Media Pribadi
              </p>

              <h1 className="font-display text-4xl lg:text-[2.75rem] font-bold tracking-tight leading-[1.1] text-[#111315] [text-wrap:balance]">
                Bagikan media dengan tautan langsung.
              </h1>

              <p className="text-[15.5px] leading-relaxed text-[#4F5660] max-w-[44ch]">
                Unggah foto, video, audio, atau dokumen dari perangkat Anda untuk
                mendapatkan tautan cepat yang siap dibagikan. Setiap berkas
                diperiksa keasliannya secara otomatis sebelum disimpan.
              </p>

              <div className="pt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6B7280] tabular-nums">
                <span>Gambar</span>
                <span aria-hidden="true">&middot;</span>
                <span>Video</span>
                <span aria-hidden="true">&middot;</span>
                <span>Audio</span>
                <span aria-hidden="true">&middot;</span>
                <span>PDF dan ZIP</span>
                <span aria-hidden="true">&middot;</span>
                <span>Maksimal {health.maxFileMb} MB</span>
              </div>
            </div>

            <div className="pt-6 border-t border-[#E3E6EB] flex items-center gap-2.5 text-sm text-[#4F5660]">
              <i className="fa-solid fa-shield-halved text-[#1D4ED8]" aria-hidden="true" />
              <span>Siap menerima unggahan langsung dengan pemeriksaan otomatis.</span>
            </div>
          </div>

          {/* Right Dominant Upload Canvas */}
          <div className="lg:col-span-7 flex flex-col animate-alya-enter-delay-1">
            <div className="flex-1 bg-white border border-[#E3E6EB] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6 transition-colors duration-200 hover:border-[#D3DAE4]">
              <div
                role="button"
                tabIndex={0}
                aria-label="Area tarik dan lepas berkas media"
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files?.length) {
                    void processFiles(e.dataTransfer.files);
                  }
                }}
                className={`group flex-1 min-h-[270px] rounded-xl border border-dashed px-6 py-10 flex flex-col items-center justify-center text-center transition-[transform,border-color,background-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  isDragging
                    ? 'border-[#1D4ED8] bg-[#EFF4FF] scale-[1.01] cursor-copy'
                    : 'border-[#C8CFD9] bg-[#FAFBFD] hover:border-[#1D4ED8]/65 hover:bg-[#F5F8FF] cursor-pointer'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPT_ATTRIBUTE}
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void processFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />

                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center mb-5 transition-[transform,background-color,color,border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    isDragging
                      ? 'bg-[#1D4ED8] text-white -translate-y-1 scale-105'
                      : 'bg-white border border-[#E3E6EB] text-[#1D4ED8] group-hover:-translate-y-1 group-hover:border-[#1D4ED8]/40'
                  }`}
                >
                  <i
                    className={`fa-solid fa-cloud-arrow-up text-xl ${
                      isDragging ? 'animate-alya-float' : ''
                    }`}
                    aria-hidden="true"
                  />
                </div>

                <h2 className="font-display text-xl font-semibold text-[#111315] mb-1.5 transition-colors duration-150">
                  {isDragging
                    ? 'Lepaskan berkas untuk mengunggah'
                    : 'Tarik dan lepaskan media di sini'}
                </h2>

                <p className="text-sm text-[#5B636E] max-w-[36ch] mb-6">
                  Anda juga dapat memilih beberapa berkas sekaligus atau menempel
                  gambar dari papan klip.
                </p>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="motion-press inline-flex items-center gap-2.5 px-5 py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
                >
                  <i className="fa-regular fa-folder-open" aria-hidden="true" />
                  <span>Pilih Berkas dari Perangkat</span>
                </button>
              </div>

              {/* Notice Banner */}
              {notice ? (
                <div className="animate-alya-fast flex items-start justify-between gap-3 px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B]">
                  <div className="flex items-start gap-2.5">
                    <i
                      className="fa-solid fa-circle-exclamation mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{notice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNotice(null)}
                    aria-label="Tutup pemberitahuan"
                    className="motion-press text-[#991B1B] hover:text-[#7F1D1D] cursor-pointer"
                  >
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {/* Active Upload Progress & Errors */}
              {tasks.length > 0 ? (
                <div className="space-y-3">
                  {tasks.map((task) => (
                    <div
                      key={task.id}
                      className="animate-alya-fast px-4 py-3 rounded-xl bg-[#F7F8FA] border border-[#E3E6EB] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-[#111315] truncate">
                          {task.filename}
                        </span>
                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                          {task.state === 'uploading' ? (
                            <span className="text-xs font-semibold text-[#1D4ED8]">
                              {task.progress}%
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setTasks((prev) =>
                                  prev.filter((item) => item.id !== task.id)
                                )
                              }
                              aria-label="Hapus pesan kesalahan"
                              className="motion-press text-xs text-[#6B7280] hover:text-[#111315] cursor-pointer"
                            >
                              <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      {task.state === 'uploading' ? (
                        <div className="relative h-1.5 w-full rounded-full bg-[#E3E6EB] overflow-hidden">
                          <div
                            className="h-full w-full bg-[#1D4ED8] origin-left transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
                            style={{
                              transform: `scaleX(${Math.max(0.06, task.progress / 100)})`,
                            }}
                          />
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent animate-alya-sheen" />
                        </div>
                      ) : (
                        <p className="flex items-center gap-2 text-xs font-medium text-[#B91C1C]">
                          <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
                          <span>{task.error}</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Immediate Shareable Link for Latest Upload */}
              {latestItem ? (
                <div
                  key={latestItem.id}
                  className="animate-alya-scale pt-5 border-t border-[#E3E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D] mb-1">
                      <i
                        className="fa-solid fa-circle-check animate-alya-pop"
                        aria-hidden="true"
                      />
                      <span>Tautan siap dibagikan</span>
                    </div>
                    <p className="text-sm font-medium text-[#111315] truncate">
                      {latestItem.url}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(`latest-${latestItem.id}`, latestItem.url)}
                      className="motion-press inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#111315] hover:bg-[#272B30] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <i
                        className={
                          copiedId === `latest-${latestItem.id}`
                            ? 'fa-solid fa-check text-[#4ADE80] animate-alya-pop'
                            : 'fa-regular fa-copy'
                        }
                        aria-hidden="true"
                      />
                      <span>
                        {copiedId === `latest-${latestItem.id}`
                          ? 'Tersalin'
                          : 'Salin Tautan'}
                      </span>
                    </button>
                    <a
                      href={latestItem.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="motion-press inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#D4D8DF] text-[#374151] hover:text-[#111315] hover:border-[#9CA3AF]"
                      aria-label="Buka tautan di tab baru"
                    >
                      <i
                        className="fa-solid fa-arrow-up-right-from-square text-xs"
                        aria-hidden="true"
                      />
                    </a>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Session Gallery */}
      <section
        id="galeri"
        className="border-t border-[#E3E6EB] max-w-[1160px] mx-auto px-6 py-12"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#111315]">
              Berkas Terunggah
            </h2>
            <p className="text-sm text-[#5B636E] mt-1 tabular-nums">
              {items.length === 0
                ? 'Daftar media yang Anda unggah pada sesi ini akan tampil di sini.'
                : `${items.length} berkas tersimpan dalam daftar sesi ini.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="Saring jenis berkas"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#ECEFF3]"
            >
              {FILTER_LABELS.map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? 'bg-white text-[#111315]'
                      : 'text-[#5B636E] hover:text-[#111315]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {items.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setItems([]);
                  setLatestItem(null);
                  setLightboxItem(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B636E] hover:text-[#B91C1C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <i className="fa-regular fa-trash-can" aria-hidden="true" />
                <span>Bersihkan</span>
              </button>
            ) : null}
          </div>
        </div>

            {filteredItems.length === 0 ? (
          <div className="animate-alya-fast bg-white border border-[#E3E6EB] rounded-2xl px-6 py-14 text-center">
            <div className="w-11 h-11 rounded-xl bg-[#F7F8FA] border border-[#E3E6EB] text-[#6B7280] flex items-center justify-center mx-auto mb-4">
              <i className="fa-regular fa-images text-lg" aria-hidden="true" />
            </div>
            <h3 className="font-display text-lg font-semibold text-[#111315] mb-1">
              {items.length === 0
                ? 'Belum ada media yang diunggah'
                : 'Tidak ada berkas pada kategori ini'}
            </h3>
            <p className="text-sm text-[#5B636E] max-w-[40ch] mx-auto mb-5">
              {items.length === 0
                ? 'Unggah gambar, video, audio, atau dokumen melalui area di atas untuk langsung memperoleh tautan berbagi.'
                : 'Pilih kategori lain atau unggah berkas baru sesuai jenis yang diinginkan.'}
            </p>
            {items.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="motion-press inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D4D8DF] bg-white hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-sm font-semibold text-[#111315] cursor-pointer whitespace-nowrap shrink-0"
              >
                <i className="fa-solid fa-plus text-xs" aria-hidden="true" />
                <span>Unggah Berkas Pertama</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="motion-press inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D4D8DF] bg-white hover:border-[#111315] text-sm font-semibold text-[#111315] cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Tampilkan Semua</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredItems.map((item, idx) => (
              <article
                key={item.id}
                style={{ animationDelay: `${Math.min(idx * 45, 225)}ms` }}
                className="animate-alya-enter motion-card bg-white border border-[#E3E6EB] rounded-2xl overflow-hidden flex flex-col"
              >
                {/* Media Preview Stage */}
                <button
                  type="button"
                  onClick={() => setLightboxItem(item)}
                  className="group relative aspect-[4/3] w-full bg-[#F1F3F6] overflow-hidden flex items-center justify-center cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8]"
                  aria-label={`Pratinjau ${item.filename}`}
                >
                  {item.category === 'image' && !item.previewBroken ? (
                    <img
                      src={item.url}
                      alt={item.filename}
                      referrerPolicy="no-referrer"
                      onError={() => markPreviewBroken(item.id)}
                      className="w-full h-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
                    />
                  ) : item.category === 'video' ? (
                    <div className="w-full h-full bg-[#16191D] flex flex-col items-center justify-center gap-2 text-white">
                      <i
                        className="fa-solid fa-circle-play text-3xl opacity-90 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-110"
                        aria-hidden="true"
                      />
                      <span className="text-xs font-medium text-white/80">
                        Putar Pratinjau Video
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2.5 text-[#4F5660] px-4">
                      <i
                        className={`${categoryIconClass(item.category, item.contentType)} text-3xl text-[#1D4ED8] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5`}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-semibold text-[#4F5660]">
                        {item.label}
                      </span>
                    </div>
                  )}

                  <span className="absolute right-3 bottom-3 w-8 h-8 rounded-lg bg-[#111315]/75 text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]">
                    <i className="fa-solid fa-magnifying-glass-plus text-xs" aria-hidden="true" />
                  </span>
                </button>

                {/* Item Details & Actions */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div className="min-w-0">
                    <h3
                      className="font-sans text-sm font-semibold text-[#111315] truncate"
                      title={item.filename}
                    >
                      {item.filename}
                    </h3>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[#6B7280] tabular-nums">
                      <span>{item.label}</span>
                      <span aria-hidden="true">&middot;</span>
                      <span>{formatFileSize(item.size)}</span>
                      <span aria-hidden="true">&middot;</span>
                      <span>{item.uploadedAt}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(item.id, item.url)}
                      className="motion-press flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#F3F5F8] hover:bg-[#E7EBF1] text-[#111315] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <i
                        className={
                          copiedId === item.id
                            ? 'fa-solid fa-check text-[#15803D] animate-alya-pop'
                            : 'fa-regular fa-copy'
                        }
                        aria-hidden="true"
                      />
                      <span>{copiedId === item.id ? 'Tersalin' : 'Salin Tautan'}</span>
                    </button>

                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Buka ${item.filename}`}
                      className="motion-press inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E3E6EB] text-[#4F5660] hover:text-[#111315] hover:border-[#BFC6D0] shrink-0"
                    >
                      <i
                        className="fa-solid fa-arrow-up-right-from-square text-xs"
                        aria-hidden="true"
                      />
                    </a>

                    <button
                      type="button"
                      onClick={() => handleRemoveItem(item.id)}
                      aria-label={`Hapus ${item.filename} dari daftar`}
                      className="motion-press inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E3E6EB] text-[#4F5660] hover:text-[#B91C1C] hover:border-[#FECACA] cursor-pointer shrink-0"
                    >
                      <i className="fa-regular fa-trash-can text-xs" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Plain-Language Security & Standards Strip */}
      <section
        id="keamanan"
        className="border-t border-[#E3E6EB] max-w-[1160px] mx-auto px-6 py-14"
      >
        <div className="max-w-xl mb-10">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#111315] [text-wrap:balance]">
            Perlindungan berlapis di setiap unggahan.
          </h2>
          <p className="text-sm text-[#5B636E] mt-2 leading-relaxed">
            Dirancang agar pengelolaan media tetap sederhana bagi pengguna,
            sementara seluruh proses pemeriksaan berlangsung ketat di sisi server.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="group pt-5 border-t border-[#D4D8DF] hover:border-[#1D4ED8] transition-colors duration-200 space-y-2.5">
            <div className="flex items-center gap-2.5 text-[#111315]">
              <i
                className="fa-solid fa-shield-halved text-[#1D4ED8] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
              <h3 className="font-display text-base font-semibold">
                01. Verifikasi Isi Asli
              </h3>
            </div>
            <p className="text-sm leading-relaxed text-[#5B636E]">
              Setiap berkas diperiksa struktur aslinya sebelum disimpan, sehingga
              berkas berbahaya atau skrip tersamar otomatis ditolak.
            </p>
          </div>

          <div className="group pt-5 border-t border-[#D4D8DF] hover:border-[#1D4ED8] transition-colors duration-200 space-y-2.5">
            <div className="flex items-center gap-2.5 text-[#111315]">
              <i
                className="fa-solid fa-key text-[#1D4ED8] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
              <h3 className="font-display text-base font-semibold">
                02. Izin Unggah Sementara
              </h3>
            </div>
            <p className="text-sm leading-relaxed text-[#5B636E]">
              Pengiriman berkas memakai tanda tangan sekali pakai yang hanya
              berlaku singkat dan tidak pernah memaparkan kredensial penyimpanan.
            </p>
          </div>

          <div className="group pt-5 border-t border-[#D4D8DF] hover:border-[#1D4ED8] transition-colors duration-200 space-y-2.5">
            <div className="flex items-center gap-2.5 text-[#111315]">
              <i
                className="fa-solid fa-gauge-high text-[#1D4ED8] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
              <h3 className="font-display text-base font-semibold">
                03. Kendali Kecepatan Akses
              </h3>
            </div>
            <p className="text-sm leading-relaxed text-[#5B636E]">
              Pembatasan permintaan otomatis melindungi layanan dari lonjakan
              tidak wajar agar unggahan pribadi tetap cepat dan responsif.
            </p>
          </div>
        </div>
      </section>

      {/* Subtle Floating Action Toast */}
      {toastMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-5 z-40 animate-alya-scale inline-flex items-center gap-2.5 px-4 py-3 rounded-xl bg-[#111315] text-white text-xs font-semibold border border-white/10"
        >
          <i className="fa-solid fa-circle-check text-[#4ADE80]" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      ) : null}

      {/* Media Lightbox Modal */}
      {lightboxItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau ${lightboxItem.filename}`}
          onClick={() => setLightboxItem(null)}
          className="animate-alya-backdrop fixed inset-0 z-50 bg-[#111315]/80 backdrop-blur-xs p-4 sm:p-8 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-alya-scale w-full max-w-3xl bg-white rounded-2xl overflow-hidden border border-[#E3E6EB]"
          >
            <div className="px-5 py-4 border-b border-[#E3E6EB] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-base font-semibold text-[#111315] truncate">
                  {lightboxItem.filename}
                </h3>
                <p className="text-xs text-[#6B7280] tabular-nums">
                  {lightboxItem.label} &middot; {formatFileSize(lightboxItem.size)} &middot;{' '}
                  {lightboxItem.uploadedAt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                aria-label="Tutup pratinjau"
                className="motion-press w-9 h-9 rounded-lg border border-[#E3E6EB] text-[#4F5660] hover:text-[#111315] flex items-center justify-center cursor-pointer shrink-0"
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>

            <div className="bg-[#111315] flex items-center justify-center min-h-[280px] max-h-[65vh] p-4">
              {lightboxItem.category === 'image' ? (
                <img
                  src={lightboxItem.url}
                  alt={lightboxItem.filename}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[60vh] object-contain rounded"
                />
              ) : lightboxItem.category === 'video' ? (
                <video
                  src={lightboxItem.url}
                  controls
                  className="max-w-full max-h-[60vh] rounded"
                />
              ) : lightboxItem.category === 'audio' ? (
                <div className="w-full max-w-md bg-white rounded-xl p-6 text-center space-y-4">
                  <i className="fa-solid fa-music text-3xl text-[#1D4ED8]" aria-hidden="true" />
                  <p className="text-sm font-medium text-[#111315] truncate">
                    {lightboxItem.filename}
                  </p>
                  <audio src={lightboxItem.url} controls className="w-full" />
                </div>
              ) : (
                <div className="bg-white rounded-xl p-8 text-center space-y-3 max-w-sm">
                  <i
                    className={`${categoryIconClass(
                      lightboxItem.category,
                      lightboxItem.contentType
                    )} text-4xl text-[#1D4ED8]`}
                    aria-hidden="true"
                  />
                  <p className="text-sm font-semibold text-[#111315]">
                    {lightboxItem.filename}
                  </p>
                  <p className="text-xs text-[#5B636E]">
                    Dokumen ini disajikan sebagai unduhan aman untuk mencegah
                    eksekusi konten di peramban.
                  </p>
                  <a
                    href={lightboxItem.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="motion-press inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF]"
                  >
                    <i className="fa-solid fa-download" aria-hidden="true" />
                    <span>Unduh Berkas</span>
                  </a>
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-[#E3E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#4F5660] truncate">{lightboxItem.url}</p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleCopyUrl(`modal-${lightboxItem.id}`, lightboxItem.url)
                  }
                  className="motion-press inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <i
                    className={
                      copiedId === `modal-${lightboxItem.id}`
                        ? 'fa-solid fa-check animate-alya-pop'
                        : 'fa-regular fa-copy'
                    }
                    aria-hidden="true"
                  />
                  <span>
                    {copiedId === `modal-${lightboxItem.id}`
                      ? 'Tersalin'
                      : 'Salin Tautan'}
                  </span>
                </button>
                <a
                  href={lightboxItem.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="motion-press inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D4D8DF] text-[#111315] hover:bg-[#F7F8FA] text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <i
                    className="fa-solid fa-arrow-up-right-from-square text-[11px]"
                    aria-hidden="true"
                  />
                  <span>Buka Tautan</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
