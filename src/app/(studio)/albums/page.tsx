import type { Metadata } from 'next';

import { PageFrame } from '@/components/page-frame';
import { PageHeader } from '@/components/page-header';
import { AlbumsWorkspace } from '@/features/albums/albums-workspace';
import { getServerI18n } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('nav.albums') };
}

export default async function AlbumsPage() {
  const { t } = await getServerI18n();

  return (
    <PageFrame>
      <PageHeader
        eyebrow={t('albums.eyebrow')}
        phase={t('albums.phase')}
        title={t('albums.title')}
        description={t('albums.live.description')}
      />
      <AlbumsWorkspace />
    </PageFrame>
  );
}
