import type { Metadata } from 'next';

import { AlbumDesigner } from '@/features/albums/designer/album-designer';
import { getServerI18n } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return { title: t('designer.metadata') };
}

export default async function AlbumDesignerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AlbumDesigner albumId={id} />;
}
