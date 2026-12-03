import { Badge } from '@astryxdesign/core/Badge';
import { HStack } from '@astryxdesign/core/HStack';
import type { Metadata } from 'next';

import { PageFrame } from '@/components/page-frame';
import { PageHeader } from '@/components/page-header';
import { LibraryWorkspace } from '@/features/library/library-workspace';
import { getServerI18n } from '@/lib/i18n/server';
import { getSystemInfo } from '@/lib/system/info';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('nav.library') };
}

export default async function LibraryPage() {
  const { t } = await getServerI18n();
  const info = await getSystemInfo();

  return (
    <PageFrame>
      <PageHeader
        eyebrow={t('library.eyebrow')}
        phase={t('library.phase')}
        title={t('library.title')}
        description={t('library.description')}
      />
      <HStack gap={2} wrap="wrap">
        <Badge variant="success" label={t('library.badge.uploads')} />
        <Badge variant="success" label={t('library.badge.exif')} />
        <Badge variant="success" label={t('library.badge.thumbnails')} />
        <Badge variant="neutral" label={t('library.badge.formats')} />
      </HStack>
      <LibraryWorkspace roots={info.filesystemRoots} maxUploadMb={info.maxUploadMb} />
    </PageFrame>
  );
}
