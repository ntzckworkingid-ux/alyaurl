import { MediaUploader } from '@/components/MediaUploader';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1 flex flex-col">
        <MediaUploader />
      </main>
      <SiteFooter />
    </>
  );
}
