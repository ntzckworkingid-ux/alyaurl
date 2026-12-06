'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function SiteHeader() {
  const pathname = usePathname();
  const isDocs = pathname?.startsWith('/docs');
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  function handleQuickPick() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('alya:open-picker'));
    }
  }

  return (
    <header
      className={`sticky top-0 z-30 backdrop-blur-md border-b transition-[background-color,border-color] duration-200 ${
        scrolled
          ? 'bg-white/90 border-[#D8DDE6]'
          : 'bg-[#F7F8FA]/90 border-[#E3E6EB]'
      }`}
    >
      <div className="max-w-[1160px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <Link
          href="/"
          className="font-display text-[19px] font-bold tracking-tight text-[#111315] hover:text-[#1D4ED8] transition-colors duration-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
        >
          Alya Media
        </Link>

        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4F5660]"
        >
          <Link
            href="/"
            data-active={!isDocs}
            className={`motion-nav-link whitespace-nowrap shrink-0 py-1 transition-colors duration-200 hover:text-[#111315] ${
              !isDocs ? 'text-[#111315]' : ''
            }`}
          >
            Unggah
          </Link>
          <Link
            href="/#galeri"
            className="motion-nav-link whitespace-nowrap shrink-0 py-1 transition-colors duration-200 hover:text-[#111315]"
          >
            Galeri
          </Link>
          <Link
            href="/#keamanan"
            className="motion-nav-link whitespace-nowrap shrink-0 py-1 transition-colors duration-200 hover:text-[#111315]"
          >
            Keamanan
          </Link>
          <Link
            href="/docs"
            data-active={Boolean(isDocs)}
            className={`motion-nav-link whitespace-nowrap shrink-0 py-1 transition-colors duration-200 hover:text-[#111315] ${
              isDocs ? 'text-[#111315]' : ''
            }`}
          >
            Dokumentasi API
          </Link>
        </nav>

        <div className="flex items-center shrink-0">
          {isDocs ? (
            <Link
              href="/"
              className="group motion-press inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
            >
              <i
                className="fa-solid fa-cloud-arrow-up text-xs transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
              <span>Buka Pengunggah</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={handleQuickPick}
              className="group motion-press inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
            >
              <i
                className="fa-solid fa-arrow-up-from-bracket text-xs transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
              <span>Pilih Berkas</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact single-row mobile nav */}
      <nav
        aria-label="Navigasi seluler"
        className="md:hidden border-t border-[#E3E6EB] px-6 py-2 flex items-center gap-6 overflow-x-auto text-xs font-medium text-[#4F5660]"
      >
        <Link
          href="/"
          className={`whitespace-nowrap shrink-0 transition-colors ${!isDocs ? 'text-[#1D4ED8] font-semibold' : ''}`}
        >
          Unggah
        </Link>
        <Link href="/#galeri" className="whitespace-nowrap shrink-0 transition-colors">
          Galeri
        </Link>
        <Link href="/#keamanan" className="whitespace-nowrap shrink-0 transition-colors">
          Keamanan
        </Link>
        <Link
          href="/docs"
          className={`whitespace-nowrap shrink-0 transition-colors ${isDocs ? 'text-[#1D4ED8] font-semibold' : ''}`}
        >
          Dokumentasi API
        </Link>
      </nav>
    </header>
  );
}
