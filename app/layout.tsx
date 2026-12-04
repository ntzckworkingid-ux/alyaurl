import type { Metadata } from 'next';
import {
  Bricolage_Grotesque,
  IBM_Plex_Mono,
  Plus_Jakarta_Sans,
} from 'next/font/google';
import '@fortawesome/fontawesome-free/css/all.min.css';
import './globals.css';

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-bricolage',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const ibmMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-ibm-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Alya Media — Penyimpanan dan Pengunggah Media Pribadi',
  description:
    'Platform unggah media pribadi berbasis Next.js dan Vercel dengan perlindungan keamanan ketat dan dokumentasi API.',
  openGraph: {
    title: 'Alya Media — Penyimpanan dan Pengunggah Media Pribadi',
    description:
      'Platform unggah media pribadi berbasis Next.js dan Vercel dengan perlindungan keamanan ketat dan dokumentasi API.',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${bricolage.variable} ${jakarta.variable} ${ibmMono.variable}`}
    >
      <body className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#111315] selection:bg-[#1D4ED8]/15 selection:text-[#1D4ED8]">
        {children}
      </body>
    </html>
  );
}
