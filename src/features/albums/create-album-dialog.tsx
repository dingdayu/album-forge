'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import type { AlbumOrientation, CreateAlbumInput } from '@/features/albums/api';
import { useCreateAlbum, useTemplates } from '@/features/albums/hooks';
import { templateLabelKey } from '@/features/albums/template-labels';
import { ApiError } from '@/lib/api/client';

const MAX_NAME_LENGTH = 160;

const A4_PORTRAIT = {
  id: 'a4-portrait',
  orientation: 'portrait',
  pageWidthMm: 210,
  pageHeightMm: 297,
  labelKey: 'albums.create.preset.a4Portrait',
} as const satisfies PagePreset;

interface PagePreset {
  id: string;
  orientation: AlbumOrientation;
  pageWidthMm: number;
  pageHeightMm: number;
  /** Lay-flat spine / finished thickness recorded on the album. */
  spineMm?: number;
  labelKey:
    | 'albums.create.preset.a4Portrait'
    | 'albums.create.preset.a4Landscape'
    | 'albums.create.preset.twelveInch'
    | 'albums.create.preset.tenInch'
    | 'albums.create.preset.eightByTen'
    | 'albums.create.preset.album33';
}

export const PAGE_PRESETS: readonly PagePreset[] = [
  A4_PORTRAIT,
  {
    id: 'a4-landscape',
    orientation: 'landscape',
    pageWidthMm: 297,
    pageHeightMm: 210,
    labelKey: 'albums.create.preset.a4Landscape',
  },
  {
    id: 'twelve-inch',
    orientation: 'portrait',
    pageWidthMm: 304.8,
    pageHeightMm: 304.8,
    labelKey: 'albums.create.preset.twelveInch',
  },
  {
    id: 'ten-inch',
    orientation: 'portrait',
    pageWidthMm: 254,
    pageHeightMm: 254,
    labelKey: 'albums.create.preset.tenInch',
  },
  {
    id: 'eight-by-ten',
    orientation: 'portrait',
    pageWidthMm: 203.2,
    pageHeightMm: 254,
    labelKey: 'albums.create.preset.eightByTen',
  },
  {
    id: 'album-33',
    orientation: 'portrait',
    pageWidthMm: 330,
    pageHeightMm: 339,
    spineMm: 55,
    labelKey: 'albums.create.preset.album33',
  },
];

const BLANK_TEMPLATE = '__blank__';

/** Match an initial template's physical page to a known size preset. */
export function presetForPageSize(pageWidthMm: number, pageHeightMm: number): PagePreset | null {
  return (
    PAGE_PRESETS.find(
      (preset) =>
        Math.abs(preset.pageWidthMm - pageWidthMm) < 0.01 &&
        Math.abs(preset.pageHeightMm - pageHeightMm) < 0.01,
    ) ?? null
  );
}

function formatMm(value: number): string {
  return value.toFixed(1).replace(/\.0+$/, '');
}

export function CreateAlbumDialog({
  isOpen,
  onOpenChange,
  initialTemplateSlug,
  initialPresetId,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  initialTemplateSlug?: string;
  initialPresetId?: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [presetId, setPresetId] = useState<string>(initialPresetId ?? A4_PORTRAIT.id);
  const [templateSlug, setTemplateSlug] = useState(initialTemplateSlug ?? BLANK_TEMPLATE);
  const [hasNameError, setHasNameError] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const templatesQuery = useTemplates(isOpen);
  const createAlbum = useCreateAlbum();

  const preset: PagePreset =
    PAGE_PRESETS.find((candidate) => candidate.id === presetId) ?? A4_PORTRAIT;
  const templates = templatesQuery.data?.items ?? [];

  const templateOptions = [
    {
      value: BLANK_TEMPLATE,
      label: t('albums.create.template.blank'),
      description: t('albums.create.template.blankDescription'),
    },
    ...templates.map((template) => {
      const labelKey = templateLabelKey(template.slug);
      return {
        value: template.slug,
        label: labelKey ? t(labelKey) : template.name,
        description: t('albums.create.template.optionDescription', {
          frames: template.frameCount,
          width: formatMm(template.pageWidthMm),
          height: formatMm(template.pageHeightMm),
        }),
      };
    }),
  ];

  async function handleSubmit(): Promise<void> {
    if (createAlbum.isPending) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setHasNameError(true);
      return;
    }

    setHasNameError(false);
    setFormError(null);

    const input: CreateAlbumInput = {
      name: trimmedName,
      description: description.trim() || undefined,
      orientation: preset.orientation,
      pageWidthMm: preset.pageWidthMm,
      pageHeightMm: preset.pageHeightMm,
      spineMm: preset.spineMm,
      templateSlug: templateSlug === BLANK_TEMPLATE ? undefined : templateSlug,
    };

    try {
      const result = await createAlbum.mutateAsync(input);
      onOpenChange(false);
      router.push(`/albums/${result.album.id}`);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : t('albums.create.errorDescription'));
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={620}
      maxHeight="90dvh"
      padding={4}
      purpose="form"
    >
      <Layout
        header={
          <DialogHeader
            title={t('albums.create.title')}
            subtitle={t('albums.create.subtitle')}
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {formError && (
                <Banner
                  status="error"
                  title={t('albums.create.errorTitle')}
                  description={formError}
                  isDismissable
                  onDismiss={() => setFormError(null)}
                />
              )}

              <TextInput
                label={t('albums.create.name.label')}
                value={name}
                onChange={(value) => {
                  setName(value.slice(0, MAX_NAME_LENGTH));
                  setHasNameError(false);
                  setFormError(null);
                }}
                placeholder={t('albums.create.name.placeholder')}
                description={t('albums.create.name.counter', { count: name.length })}
                status={
                  hasNameError
                    ? { type: 'error', message: t('albums.create.name.required') }
                    : undefined
                }
                isRequired
                hasAutoFocus
                onEnter={() => void handleSubmit()}
              />

              <Selector
                label={t('albums.create.preset.label')}
                options={PAGE_PRESETS.map((option) => ({
                  value: option.id,
                  label: t(option.labelKey),
                }))}
                value={presetId}
                onChange={(value) => {
                  if (value) setPresetId(value);
                }}
              />

              <Selector
                label={t('albums.create.template.label')}
                options={templateOptions}
                value={templateSlug}
                onChange={(value) => {
                  if (!value) return;
                  setTemplateSlug(value);
                  const template = templates.find((candidate) => candidate.slug === value);
                  if (!template) return;
                  const match = presetForPageSize(template.pageWidthMm, template.pageHeightMm);
                  if (match) setPresetId(match.id);
                }}
                isLoading={templatesQuery.isPending}
              />

              {templatesQuery.isPending && (
                <Text type="supporting" color="secondary">
                  {t('albums.create.template.loading')}
                </Text>
              )}

              {templatesQuery.isError && (
                <Banner
                  status="warning"
                  title={t('albums.create.template.errorTitle')}
                  description={t('albums.create.template.errorDescription')}
                  endContent={
                    <Button
                      label={t('common.retry')}
                      variant="ghost"
                      size="sm"
                      onClick={() => void templatesQuery.refetch()}
                    />
                  }
                />
              )}

              <TextArea
                label={t('albums.create.description.label')}
                value={description}
                onChange={setDescription}
                placeholder={t('albums.create.description.placeholder')}
                maxLength={2000}
                rows={3}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack justify="end" gap={2} wrap="wrap">
              <Button
                label={t('albums.create.cancel')}
                variant="secondary"
                isDisabled={createAlbum.isPending}
                onClick={() => onOpenChange(false)}
              />
              <Button
                label={
                  createAlbum.isPending ? t('albums.create.submitting') : t('albums.create.submit')
                }
                variant="primary"
                isLoading={createAlbum.isPending}
                onClick={() => void handleSubmit()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
