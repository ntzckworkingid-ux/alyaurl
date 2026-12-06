import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-[#E3E6EB] bg-white">
      <div className="max-w-[1160px] mx-auto px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-[#6B7280]">
        <p className="text-[#4F5660]">
          Alya Media &middot; Penyimpanan media cepat dan aman.
        </p>
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="hover:text-[#111315] transition-colors whitespace-nowrap shrink-0 motion-nav-link"
          >
            Pengunggah
          </Link>
          <Link
            href="/docs"
            className="hover:text-[#111315] transition-colors whitespace-nowrap shrink-0 motion-nav-link"
          >
            Dokumentasi API
          </Link>
        </div>
      </div>
    </footer>
  );
}
