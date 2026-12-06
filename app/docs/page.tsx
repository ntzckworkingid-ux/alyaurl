import type { Metadata } from 'next';
import { ApiDocsClient } from '@/components/ApiDocsClient';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export const metadata: Metadata = {
  title: 'Dokumentasi API — Alya Media',
  description:
    'Panduan integrasi API pengunggah media dua tahap dengan validasi keamanan ketat dan dukungan Vercel.',
};

export default function DocsPage() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <ApiDocsClient />
      </main>
      <SiteFooter />
    </>
  );
}
