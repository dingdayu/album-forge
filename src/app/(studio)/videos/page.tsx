import type { Metadata } from 'next';

import { PageFrame } from '@/components/page-frame';
import { PageHeader } from '@/components/page-header';
import { VideosWorkspace } from '@/features/videos/videos-workspace';
import { getServerI18n } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('videos.title') };
}

export default async function VideosPage() {
  const { t } = await getServerI18n();
  return (
    <PageFrame>
      <PageHeader
        eyebrow={t('videos.eyebrow')}
        phase={t('videos.phase')}
        title={t('videos.title')}
        description={t('videos.description')}
      />
      <VideosWorkspace />
    </PageFrame>
  );
}
