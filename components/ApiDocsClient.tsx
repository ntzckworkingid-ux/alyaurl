'use client';

import { useEffect, useMemo, useState } from 'react';
import { ALLOWED_MEDIA_TYPES } from '@/lib/media-policy';

type LangTab = 'curl' | 'javascript' | 'nodejs' | 'python';

const NAV_SECTIONS = [
  { id: 'alur', label: 'Alur Unggah' },
  { id: 'keamanan-api', label: 'Kebijakan Keamanan' },
  { id: 'endpoint', label: 'Endpoint Unggah' },
  { id: 'format', label: 'Format Diizinkan' },
  { id: 'contoh', label: 'Contoh Integrasi' },
  { id: 'vercel', label: 'Konfigurasi Vercel' },
];

const STATUS_CODES = [
  { code: '200', meaning: 'Berhasil', detail: 'Tautan unggah bertanda tangan berhasil dibuat atau berkas tersimpan.' },
  { code: '400', meaning: 'Permintaan Tidak Valid', detail: 'Format JSON salah, ukuran tidak valid, atau parameter tidak lengkap.' },
  { code: '403', meaning: 'Tanda Tangan Ditolak', detail: 'Tautan unggah sementara kedaluwarsa, tidak cocok, atau sudah pernah dipakai.' },
  { code: '413', meaning: 'Ukuran Melebihi Batas', detail: 'Ukuran berkas melebihi batas MAX_FILE_MB yang ditentukan server.' },
  { code: '415', meaning: 'Jenis Berkas Ditolak', detail: 'Tipe MIME tidak ada di daftar izin atau tanda tangan biner tidak cocok.' },
  { code: '429', meaning: 'Batas Permintaan', detail: 'Terlalu banyak permintaan dalam 1 menit. Periksa header Retry-After.' },
  { code: '500', meaning: 'Kesalahan Server', detail: 'Kegagalan internal saat menyiapkan penyimpanan atau menulis berkas.' },
];

const ENV_VARS = [
  { name: 'R2_ACCOUNT_ID', required: 'Produksi R2', desc: 'ID akun Cloudflare R2 tempat bucket penyimpanan berada.' },
  { name: 'R2_ACCESS_KEY_ID', required: 'Produksi R2', desc: 'Access Key ID dari token API Cloudflare R2 (izin baca & tulis objek).' },
  { name: 'R2_SECRET_ACCESS_KEY', required: 'Produksi R2', desc: 'Secret Access Key pasangan token API Cloudflare R2.' },
  { name: 'R2_BUCKET_NAME', required: 'Produksi R2', desc: 'Nama bucket R2 tujuan penyimpanan berkas media.' },
  { name: 'PUBLIC_CDN_URL', required: 'Produksi R2', desc: 'Domain publik CDN R2 (misalnya https://cdn.domainanda.com) tanpa garis miring akhir.' },
  { name: 'MAX_FILE_MB', required: 'Opsional', desc: 'Batas ukuran berkas maksimal dalam megabita (bawaan: 50).' },
  { name: 'RATE_LIMIT_MAX', required: 'Opsional', desc: 'Batas permintaan unggah per IP setiap 60 detik (bawaan: 30).' },
  { name: 'ALLOWED_ORIGINS', required: 'Opsional', desc: 'Daftar origin lintas domain yang diizinkan, dipisahkan koma.' },
];

export function ApiDocsClient() {
  const [origin, setOrigin] = useState('https://domain-anda.vercel.app');
  const [lang, setLang] = useState<LangTab>('curl');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [maxFileMb, setMaxFileMb] = useState(50);
  const [activeSection, setActiveSection] = useState<string>(NAV_SECTIONS[0].id);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      setOrigin(window.location.origin);
    }

    fetch('/api/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (typeof data.maxFileMb === 'number') setMaxFileMb(data.maxFileMb);
      })
      .catch(() => {
        // Ignore if probe unavailable
      });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const elements = NAV_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null
    );
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-18% 0px -65% 0px', threshold: 0.01 }
    );

    for (const el of elements) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  const codeSnippets = useMemo<Record<LangTab, string>>(() => {
    return {
      curl: `# 1. Minta tautan unggah bertanda tangan (alias: ${origin}/upload)
RESPONSE=$(curl -sS -X POST "${origin}/api/upload" \\
  -H "Content-Type: application/json" \\
  -d '{
    "filename": "foto-produk.jpg",
    "contentType": "image/jpeg",
    "size": 245120
  }')

UPLOAD_URL=$(echo "$RESPONSE" | jq -r '.upload_url')
RESULT_URL=$(echo "$RESPONSE" | jq -r '.result_url')

# 2. Kirim isi biner berkas melalui PUT
curl -sS -X PUT "$UPLOAD_URL" \\
  -H "Content-Type: image/jpeg" \\
  --data-binary "@foto-produk.jpg"

echo "Tautan media: $RESULT_URL"`,

      javascript: `async function uploadMedia(file) {
  // 1. Minta tautan unggah bertanda tangan
  const initRes = await fetch("${origin}/api/upload", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type,
      size: file.size,
    }),
  });

  const init = await initRes.json();
  if (!initRes.ok || !init.status) {
    throw new Error(init.error || "Gagal menginisialisasi unggahan");
  }

  // 2. Unggah data biner langsung ke upload_url
  const putRes = await fetch(init.upload_url, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });

  if (!putRes.ok) {
    throw new Error("Gagal mengirim data biner berkas");
  }

  return init.result_url;
}`,

      nodejs: `import fs from "node:fs/promises";

const filePath = "./banner.png";
const buffer = await fs.readFile(filePath);

const initRes = await fetch("${origin}/api/upload", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    filename: "banner.png",
    contentType: "image/png",
    size: buffer.byteLength,
  }),
});

const init = await initRes.json();
if (!initRes.ok) throw new Error(init.error);

const putRes = await fetch(init.upload_url, {
  method: "PUT",
  headers: { "Content-Type": "image/png" },
  body: buffer,
});

if (!putRes.ok) throw new Error("Upload PUT gagal: " + putRes.status);
console.log("Media siap:", init.result_url);`,

      python: `import os
import requests

file_path = "foto.jpg"
file_size = os.path.getsize(file_path)

init_res = requests.post(
    "${origin}/api/upload",
    headers={
        "Content-Type": "application/json",
    },
    json={
        "filename": "foto.jpg",
        "contentType": "image/jpeg",
        "size": file_size,
    },
    timeout=15,
)
init_res.raise_for_status()
data = init_res.json()

with open(file_path, "rb") as f:
    put_res = requests.put(
        data["upload_url"],
        headers={"Content-Type": "image/jpeg"},
        data=f,
        timeout=60,
    )
    put_res.raise_for_status()

print("Tautan media:", data["result_url"])`,
    };
  }, [origin]);

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(id);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === id ? null : current));
      }, 2000);
    } catch {
      // Clipboard API may be restricted in some contexts
    }
  }

  return (
    <div className="max-w-[1160px] mx-auto px-6 py-12 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Left Sticky Section Outline */}
        <aside className="hidden lg:block lg:col-span-3 sticky top-24 animate-alya-enter">
          <p className="text-xs font-semibold text-[#6B7280] mb-3">
            Daftar Isi
          </p>
          <nav
            aria-label="Navigasi dokumentasi"
            className="border-l border-[#E3E6EB] space-y-0.5"
          >
            {NAV_SECTIONS.map((section) => {
              const isActive = activeSection === section.id;
              return (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  onClick={() => setActiveSection(section.id)}
                  aria-current={isActive ? 'location' : undefined}
                  className={`relative block pl-3.5 py-1.5 text-sm transition-all duration-200 ${
                    isActive
                      ? 'text-[#1D4ED8] font-semibold translate-x-0.5'
                      : 'text-[#4F5660] hover:text-[#111315] hover:translate-x-0.5'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute left-[-1px] top-1 bottom-1 w-[2px] rounded-full bg-[#1D4ED8] transition-all duration-200 origin-center ${
                      isActive ? 'opacity-100 scale-y-100' : 'opacity-0 scale-y-0'
                    }`}
                  />
                  {section.label}
                </a>
              );
            })}
          </nav>
        </aside>

        {/* Main Documentation Body */}
        <div className="lg:col-span-9 space-y-14 min-w-0">
          {/* Header Block */}
          <section className="space-y-4 animate-alya-enter">
            <p className="text-sm font-medium text-[#1D4ED8]">
              Referensi Integrasi
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111315] [text-wrap:balance]">
              Dokumentasi API Pengunggah Media
            </h1>
            <p className="text-[15.5px] leading-relaxed text-[#4F5660] max-w-[65ch]">
              Gunakan API dua tahap untuk mengunggah media langsung dari aplikasi,
              bot, atau backend Anda secara aman. Semua endpoint mendukung deployment
              Next.js di Vercel secara bawaan.
            </p>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-[#E3E6EB] rounded-xl px-4 py-3 motion-card">
              <div className="min-w-0">
                <p className="text-xs text-[#6B7280]">Base URL Aktif</p>
                <p className="font-mono text-sm text-[#111315] truncate mt-0.5">
                  {origin}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText('base-url', origin)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D4D8DF] text-xs font-semibold text-[#111315] hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap shrink-0 motion-press"
              >
                <i
                  className={
                    copiedKey === 'base-url'
                      ? 'fa-solid fa-check text-[#15803D] animate-alya-pop'
                      : 'fa-regular fa-copy'
                  }
                  aria-hidden="true"
                />
                <span>{copiedKey === 'base-url' ? 'Tersalin' : 'Salin URL'}</span>
              </button>
            </div>
          </section>

          {/* 1. Upload Flow */}
          <section id="alur" className="scroll-mt-24 pt-10 border-t border-[#E3E6EB] space-y-6 animate-alya-enter-delay-1">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#111315]">
                01. Alur Unggah Dua Tahap
              </h2>
              <p className="text-sm text-[#5B636E] mt-1.5 leading-relaxed">
                Arsitektur presigned upload mencegah batas payload fungsi serverless
                Vercel (4,5 MB) sekaligus menjaga kredensial penyimpanan tetap tertutup
                di server.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="group bg-white border border-[#E3E6EB] rounded-xl p-5 space-y-2 motion-card">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#111315]">
                  <i className="fa-solid fa-file-signature text-[#1D4ED8] transition-transform duration-200 group-hover:-translate-y-0.5" aria-hidden="true" />
                  <span>Tahap 1: Inisialisasi</span>
                </div>
                <p className="text-sm text-[#5B636E] leading-relaxed">
                  Kirim metadata berkas ke <code className="font-mono text-xs text-[#111315]">POST /api/upload</code>{' '}
                  (atau alias <code className="font-mono text-xs text-[#111315]">POST /upload</code>) untuk memvalidasi tipe dan ukuran.
                </p>
              </div>

              <div className="group bg-white border border-[#E3E6EB] rounded-xl p-5 space-y-2 motion-card">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#111315]">
                  <i className="fa-solid fa-cloud-arrow-up text-[#1D4ED8] transition-transform duration-200 group-hover:-translate-y-0.5" aria-hidden="true" />
                  <span>Tahap 2: Kirim Biner</span>
                </div>
                <p className="text-sm text-[#5B636E] leading-relaxed">
                  Kirim data biner berkas menggunakan metode <code className="font-mono text-xs text-[#111315]">PUT</code>{' '}
                  ke <code className="font-mono text-xs text-[#111315]">upload_url</code> sebelum masa berlaku 120 detik berakhir.
                </p>
              </div>

              <div className="group bg-white border border-[#E3E6EB] rounded-xl p-5 space-y-2 motion-card">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#111315]">
                  <i className="fa-solid fa-link text-[#1D4ED8] transition-transform duration-200 group-hover:-translate-y-0.5" aria-hidden="true" />
                  <span>Tahap 3: Gunakan Tautan</span>
                </div>
                <p className="text-sm text-[#5B636E] leading-relaxed">
                  Setelah PUT mengembalikan status 200, berkas langsung dapat diakses
                  melalui <code className="font-mono text-xs text-[#111315]">result_url</code>.
                </p>
              </div>
            </div>
          </section>

          {/* 2. Security */}
          <section id="keamanan-api" className="scroll-mt-24 pt-10 border-t border-[#E3E6EB] space-y-5">
            <h2 className="font-display text-2xl font-bold text-[#111315]">
              02. Kebijakan Keamanan
            </h2>

            <div className="bg-white border border-[#E3E6EB] rounded-xl divide-y divide-[#E3E6EB] overflow-hidden">
              <div className="p-5 flex items-start gap-3.5 transition-colors duration-150 hover:bg-[#FAFBFD]">
                <i className="fa-solid fa-shield-halved text-[#1D4ED8] mt-1 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="font-sans text-sm font-semibold text-[#111315]">
                    Validasi MIME Ketat dan Pemeriksaan Magic Bytes
                  </h3>
                  <p className="text-sm text-[#5B636E] mt-1 leading-relaxed">
                    Konten aktif seperti SVG, HTML, dan skrip ditolak secara eksplisit.
                    Nama berkas tidak pernah dipakai sebagai jalur penyimpanan; server
                    membangkitkan kunci acak kriptografi dan memverifikasi tanda tangan
                    biner berkas pada mode penyimpanan lokal.
                  </p>
                </div>
              </div>

              <div className="p-5 flex items-start gap-3.5 transition-colors duration-150 hover:bg-[#FAFBFD]">
                <i className="fa-solid fa-gauge-high text-[#1D4ED8] mt-1 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="font-sans text-sm font-semibold text-[#111315]">
                    Rate Limiting, Single-Use Token, dan CORS Ketat
                  </h3>
                  <p className="text-sm text-[#5B636E] mt-1 leading-relaxed">
                    Setiap alamat IP dibatasi secara otomatis (bawaan 30 permintaan per
                    menit). Tautan unggah sementara hanya berlaku sekali pakai selama
                    120 detik, dan kredensial penyimpanan tetap tertutup di server.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Endpoint Specification */}
          <section id="endpoint" className="scroll-mt-24 pt-10 border-t border-[#E3E6EB] space-y-6">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#111315]">
                03. Spesifikasi Endpoint Unggah
              </h2>
              <p className="text-sm text-[#5B636E] mt-1.5">
                Tersedia pada endpoint utama dan alias rewrite Vercel yang identik.
              </p>
            </div>

            <div className="bg-white border border-[#E3E6EB] rounded-xl p-5 space-y-3 motion-card">
              <div className="flex flex-wrap items-center gap-3 font-mono text-sm">
                <span className="font-semibold text-[#1D4ED8]">POST</span>
                <span className="text-[#111315]">/api/upload</span>
                <span className="text-xs font-sans text-[#6B7280]">
                  (Alias: <code className="font-mono text-[#111315]">POST /upload</code>)
                </span>
              </div>
              <p className="text-xs text-[#5B636E]">
                Header wajib: <code className="font-mono text-[#111315]">Content-Type: application/json</code>.
                Tanpa memerlukan kunci API.
              </p>
            </div>

            {/* Request Body Table */}
            <div className="space-y-2.5">
              <h3 className="font-display text-base font-semibold text-[#111315]">
                Parameter Body JSON
              </h3>
              <div className="bg-white border border-[#E3E6EB] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#E3E6EB] text-xs font-semibold text-[#6B7280]">
                      <th className="py-3 px-4">Field</th>
                      <th className="py-3 px-4">Tipe</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E6EB] text-[#4F5660]">
                    <tr className="transition-colors duration-150 hover:bg-[#FAFBFD]">
                      <td className="py-3 px-4 font-mono text-xs text-[#111315]">filename</td>
                      <td className="py-3 px-4 font-mono text-xs">string</td>
                      <td className="py-3 px-4 text-xs">Opsional</td>
                      <td className="py-3 px-4">Nama asli berkas untuk sanitasi tampilan (maks. 180 karakter).</td>
                    </tr>
                    <tr className="transition-colors duration-150 hover:bg-[#FAFBFD]">
                      <td className="py-3 px-4 font-mono text-xs text-[#111315]">contentType</td>
                      <td className="py-3 px-4 font-mono text-xs">string</td>
                      <td className="py-3 px-4 text-xs font-semibold text-[#111315]">Wajib</td>
                      <td className="py-3 px-4">Tipe MIME media sesuai daftar izin (mis. image/jpeg, video/mp4).</td>
                    </tr>
                    <tr className="transition-colors duration-150 hover:bg-[#FAFBFD]">
                      <td className="py-3 px-4 font-mono text-xs text-[#111315]">size</td>
                      <td className="py-3 px-4 font-mono text-xs">integer</td>
                      <td className="py-3 px-4 text-xs font-semibold text-[#111315]">Wajib</td>
                      <td className="py-3 px-4 tabular-nums">Ukuran berkas dalam byte (1 hingga {maxFileMb} MB).</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Response Example */}
            <div className="space-y-2.5">
              <h3 className="font-display text-base font-semibold text-[#111315]">
                Contoh Respons Berhasil (HTTP 200)
              </h3>
              <pre className="bg-[#111315] text-[#E5E7EB] rounded-xl p-5 overflow-x-auto font-mono text-xs leading-relaxed">
{`{
  "status": true,
  "key": "a7f9c12e84b0.jpg",
  "filename": "foto-produk.jpg",
  "content_type": "image/jpeg",
  "size": 245120,
  "expires_in": 120,
  "storage_mode": "r2",
  "upload_url": "https://<account>.r2.cloudflarestorage.com/...",
  "result_url": "https://cdn.domainanda.com/a7f9c12e84b0.jpg"
}`}
              </pre>
            </div>

            {/* Status Codes */}
            <div className="space-y-2.5">
              <h3 className="font-display text-base font-semibold text-[#111315]">
                Kode Status HTTP
              </h3>
              <div className="bg-white border border-[#E3E6EB] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#E3E6EB] text-xs font-semibold text-[#6B7280]">
                      <th className="py-3 px-4">Kode</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Penjelasan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E6EB] text-[#4F5660]">
                    {STATUS_CODES.map((row) => (
                      <tr key={row.code} className="transition-colors duration-150 hover:bg-[#FAFBFD]">
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-[#111315] tabular-nums">
                          {row.code}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-[#111315] whitespace-nowrap">
                          {row.meaning}
                        </td>
                        <td className="py-3 px-4 text-sm">{row.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* 4. Allowed Formats */}
          <section id="format" className="scroll-mt-24 pt-10 border-t border-[#E3E6EB] space-y-5">
            <h2 className="font-display text-2xl font-bold text-[#111315]">
              04. Format Media yang Diizinkan
            </h2>
            <div className="bg-white border border-[#E3E6EB] rounded-xl overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[#E3E6EB] text-xs font-semibold text-[#6B7280]">
                    <th className="py-3 px-4">Tipe MIME</th>
                    <th className="py-3 px-4">Ekstensi</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4">Mode Sajian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E6EB] text-[#4F5660]">
                  {Object.entries(ALLOWED_MEDIA_TYPES).map(([mime, spec]) => (
                    <tr key={mime} className="transition-colors duration-150 hover:bg-[#FAFBFD]">
                      <td className="py-2.5 px-4 font-mono text-xs text-[#111315]">{mime}</td>
                      <td className="py-2.5 px-4 font-mono text-xs">{spec.ext}</td>
                      <td className="py-2.5 px-4 text-xs capitalize">{spec.category}</td>
                      <td className="py-2.5 px-4 text-xs">
                        {spec.inlineSafe ? 'Pratinjau langsung (inline)' : 'Unduhan aman (attachment)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 5. Code Examples */}
          <section id="contoh" className="scroll-mt-24 pt-10 border-t border-[#E3E6EB] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <h2 className="font-display text-2xl font-bold text-[#111315]">
                05. Contoh Integrasi
              </h2>

              <div
                role="tablist"
                aria-label="Pilih bahasa contoh kode"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#ECEFF3]"
              >
                {(
                  [
                    { id: 'curl', label: 'cURL' },
                    { id: 'javascript', label: 'JavaScript' },
                    { id: 'nodejs', label: 'Node.js' },
                    { id: 'python', label: 'Python' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={lang === tab.id}
                    onClick={() => setLang(tab.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 motion-press ${
                      lang === tab.id
                        ? 'bg-white text-[#111315] shadow-xs'
                        : 'text-[#5B636E] hover:text-[#111315]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#111315] rounded-xl overflow-hidden border border-[#23272F]">
              <div className="px-4 py-2.5 border-b border-[#23272F] flex items-center justify-between text-xs text-[#9CA3AF]">
                <span className="font-mono uppercase">{lang}</span>
                <button
                  type="button"
                  onClick={() => copyText(`snippet-${lang}`, codeSnippets[lang])}
                  className="inline-flex items-center gap-1.5 text-[#E5E7EB] hover:text-white cursor-pointer motion-press"
                >
                  <i
                    className={
                      copiedKey === `snippet-${lang}`
                        ? 'fa-solid fa-check text-[#4ADE80] animate-alya-pop'
                        : 'fa-regular fa-copy'
                    }
                    aria-hidden="true"
                  />
                  <span>
                    {copiedKey === `snippet-${lang}` ? 'Tersalin' : 'Salin Kode'}
                  </span>
                </button>
              </div>
              <pre
                key={lang}
                className="p-5 overflow-x-auto font-mono text-xs leading-relaxed text-[#F3F4F6] animate-alya-fast"
              >
                {codeSnippets[lang]}
              </pre>
            </div>
          </section>

          {/* 6. Vercel Environment Variables */}
          <section id="vercel" className="scroll-mt-24 pt-10 border-t border-[#E3E6EB] space-y-5">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#111315]">
                06. Variabel Lingkungan Vercel
              </h2>
              <p className="text-sm text-[#5B636E] mt-1 leading-relaxed">
                Tambahkan variabel berikut pada Project Settings &rarr; Environment
                Variables di Vercel untuk mengaktifkan penyimpanan permanen Cloudflare
                R2 serta pengaturan batas unggahan.
              </p>
            </div>

            <div className="bg-white border border-[#E3E6EB] rounded-xl overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[#E3E6EB] text-xs font-semibold text-[#6B7280]">
                    <th className="py-3 px-4">Variabel</th>
                    <th className="py-3 px-4">Kebutuhan</th>
                    <th className="py-3 px-4">Fungsi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E6EB] text-[#4F5660]">
                  {ENV_VARS.map((item) => (
                    <tr key={item.name} className="transition-colors duration-150 hover:bg-[#FAFBFD]">
                      <td className="py-3 px-4 font-mono text-xs text-[#111315] whitespace-nowrap">
                        {item.name}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-[#111315] whitespace-nowrap">
                        {item.required}
                      </td>
                      <td className="py-3 px-4 text-sm">{item.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
