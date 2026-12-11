'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import type { TemplateCategory, TemplateDetail } from '@/lib/albums/types';

import { CreateAlbumDialog, presetForPageSize } from './create-album-dialog';
import { templateLabelKey } from './template-labels';

function formatMm(value: number): string {
  return value.toFixed(1).replace(/\.0+$/, '');
}

/**
 * Millimetre-accurate wireframe of a template's page and frames. It uses the
 * page viewBox so a 33 × 33.9 cm template and an A4 template are immediately
 * comparable.
 */
function TemplatePreview({ template, label }: { template: TemplateDetail; label: string }) {
  const stroke = Math.max(template.pageWidthMm, template.pageHeightMm) * 0.0025;
  return (
    <AspectRatio ratio={template.pageWidthMm / template.pageHeightMm} fit="contain">
      <svg
        viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
        width="100%"
        height="100%"
        role="img"
        aria-label={label}
      >
        <rect
          x={0}
          y={0}
          width={template.pageWidthMm}
          height={template.pageHeightMm}
          fill="var(--color-background-muted)"
          stroke="var(--color-border)"
          strokeWidth={stroke}
        />
        {template.frames.map((frame, index) => (
          <rect
            key={`${template.slug}-frame-${index}`}
            x={frame.x * template.pageWidthMm}
            y={frame.y * template.pageHeightMm}
            width={frame.width * template.pageWidthMm}
            height={frame.height * template.pageHeightMm}
            fill="var(--color-accent-muted)"
            stroke="var(--color-border-emphasized)"
            strokeWidth={stroke}
          />
        ))}
      </svg>
    </AspectRatio>
  );
}

function TemplateCard({
  template,
  onUse,
}: {
  template: TemplateDetail;
  onUse: (slug: string) => void;
}) {
  const { t } = useI18n();
  const labelKey = templateLabelKey(template.slug);
  const label = labelKey ? t(labelKey) : template.name;
  const categoryKey = `templates.category.${template.category}` as const;

  return (
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <TemplatePreview template={template} label={label} />
        <Text weight="semibold">{label}</Text>
        <HStack gap={1} wrap="wrap">
          <Badge variant="neutral" label={t(categoryKey)} />
          <Badge
            variant="neutral"
            label={t('templates.card.size', {
              width: formatMm(template.pageWidthMm),
              height: formatMm(template.pageHeightMm),
            })}
          />
          <Badge
            variant="neutral"
            label={t('templates.card.frames', { count: template.frameCount })}
          />
        </HStack>
        <HStack justify="end">
          <Button
            label={t('templates.card.use')}
            variant="secondary"
            size="sm"
            icon={<StudioIcon name="plus" />}
            width="fit-content"
            onClick={() => onUse(template.slug)}
          />
        </HStack>
      </VStack>
    </Card>
  );
}

const CATEGORY_ORDER: readonly TemplateCategory[] = [
  'grid',
  'mixed',
  'feature',
  'freeform',
  'blank',
];

export function TemplateGallery({ templates }: { templates: TemplateDetail[] }) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [isCreateOpen, setCreateOpen] = useState(false);
  const sorted = templates.toSorted(
    (left, right) => CATEGORY_ORDER.indexOf(left.category) - CATEGORY_ORDER.indexOf(right.category),
  );

  function useTemplate(slug: string): void {
    setSelectedSlug(slug);
    setCreateOpen(true);
  }

  const selectedTemplate = selectedSlug
    ? templates.find((template) => template.slug === selectedSlug)
    : undefined;
  const selectedPreset = selectedTemplate
    ? presetForPageSize(selectedTemplate.pageWidthMm, selectedTemplate.pageHeightMm)
    : null;

  return (
    <>
      <Grid columns={{ minWidth: 280, max: 3 }} gap={4}>
        {sorted.map((template) => (
          <TemplateCard key={template.slug} template={template} onUse={useTemplate} />
        ))}
      </Grid>
      <CreateAlbumDialog
        key={selectedSlug ?? 'blank'}
        isOpen={isCreateOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) setSelectedSlug(null);
        }}
        initialTemplateSlug={selectedSlug ?? undefined}
        initialPresetId={selectedPreset?.id}
      />
    </>
  );
}
