'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import { albumsApi } from '@/features/albums/api';
import type { FrameDetail } from '@/lib/albums/types';
import type { PhotoAnalysis } from '@/lib/ai/schemas';
import { ApiError } from '@/lib/api/client';
import { recipeFromAnalysis } from '@/lib/edit/enhance';
import { defaultEditRecipe, type EditRecipeV1 } from '@/lib/edit/recipe';

import { readFrameRecipe } from './recipe-utils';

interface AnalysisEntry {
  analysis?: PhotoAnalysis;
  error?: string;
  isSelected: boolean;
}

function cropEligible(frame: FrameDetail): boolean {
  const recipe = readFrameRecipe(frame.recipe) ?? defaultEditRecipe();
  return recipe.rotation === 0 && !recipe.flipHorizontal && !recipe.flipVertical;
}

function recipeForAnalysis(frame: FrameDetail, analysis: PhotoAnalysis): EditRecipeV1 {
  return recipeFromAnalysis(readFrameRecipe(frame.recipe), analysis);
}

export function SmartEnhanceDialog({
  frames,
  onApply,
  onClose,
}: {
  frames: FrameDetail[];
  onApply: (recipes: Map<string, EditRecipeV1>) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [entries, setEntries] = useState<Record<string, AnalysisEntry>>({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [done, setDone] = useState(0);
  const [hasRun, setHasRun] = useState(false);

  const total = frames.length;
  const selected = frames.filter(
    (frame) => entries[frame.id]?.analysis && entries[frame.id]?.isSelected,
  );

  async function analyzeAll(): Promise<void> {
    if (isAnalyzing || frames.length === 0) return;
    setIsAnalyzing(true);
    setDone(0);
    setEntries({});
    const next: Record<string, AnalysisEntry> = {};
    const queue = [...frames];
    let cursor = 0;

    async function worker(): Promise<void> {
      while (cursor < queue.length) {
        const index = cursor;
        cursor += 1;
        const frame = queue[index];
        if (!frame?.assetId) continue;
        try {
          const result = await albumsApi.analyzeAsset(frame.assetId);
          next[frame.id] = { analysis: result.analysis, isSelected: true };
        } catch (error) {
          next[frame.id] = {
            isSelected: false,
            error:
              error instanceof ApiError && error.status === 503
                ? t('designer.enhance.notConfigured')
                : error instanceof ApiError
                  ? error.message
                  : t('designer.batch.error'),
          };
        }
        setEntries({ ...next });
        setDone((current) => current + 1);
      }
    }

    await Promise.all([worker(), worker()]);
    setIsAnalyzing(false);
    setHasRun(true);
  }

  function toggle(frameId: string, isSelected: boolean): void {
    setEntries((current) => ({
      ...current,
      [frameId]: { ...current[frameId], isSelected },
    }));
  }

  function applySelected(): void {
    const recipes = new Map<string, EditRecipeV1>();
    for (const frame of selected) {
      const analysis = entries[frame.id]?.analysis;
      if (analysis) {
        recipes.set(frame.id, recipeForAnalysis(frame, analysis));
      }
    }
    if (recipes.size > 0) {
      onApply(recipes);
    }
    onClose();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => !open && onClose()}
      width={920}
      maxHeight="88dvh"
      padding={4}
    >
      <VStack gap={4}>
        <DialogHeader
          title={t('designer.batch.title')}
          subtitle={t('designer.batch.subtitle')}
          onOpenChange={(open) => !open && onClose()}
        />

        {frames.length === 0 ? (
          <Banner status="info" title={t('designer.batch.none')} />
        ) : (
          <>
            <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
              <HStack gap={2} wrap="wrap">
                <Badge
                  variant="neutral"
                  label={t('designer.batch.selected', { count: selected.length })}
                />
                {isAnalyzing && (
                  <Badge variant="info" label={t('designer.batch.analyzing', { done, total })} />
                )}
              </HStack>
              <Button
                label={
                  isAnalyzing
                    ? t('designer.batch.analyzing', { done, total })
                    : hasRun
                      ? t('designer.enhance.action')
                      : t('designer.batch.analyze', { count: total })
                }
                variant="secondary"
                size="sm"
                icon={<StudioIcon name="sparkles" />}
                isLoading={isAnalyzing}
                isDisabled={isAnalyzing}
                onClick={() => void analyzeAll()}
              />
            </HStack>

            <VStack gap={2} isScrollable height="52dvh">
              {frames.map((frame) => {
                const entry = entries[frame.id];
                return (
                  <Card key={frame.id} padding={2} elevation="low">
                    <HStack gap={3} vAlign="start" wrap="wrap">
                      <img
                        src={`/api/v1/assets/${encodeURIComponent(frame.assetId ?? '')}/thumbnail`}
                        alt=""
                        width={72}
                        height={72}
                        style={{ objectFit: 'cover', borderRadius: 4 }}
                      />
                      <VStack gap={1} width={600} maxWidth="100%">
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text weight="semibold">
                            {t('designer.batch.frame', { index: frame.position + 1 })}
                          </Text>
                          {entry?.analysis && (
                            <>
                              <Badge
                                variant="info"
                                label={t(`designer.scene.${entry.analysis.scene}` as const)}
                              />
                              <Badge
                                variant="neutral"
                                label={t('designer.enhance.confidence', {
                                  value: Math.round(entry.analysis.confidence * 100),
                                })}
                              />
                              <Badge
                                variant="neutral"
                                label={t(
                                  `designer.look.${entry.analysis.recommended_look.preset}` as const,
                                )}
                              />
                              <Badge
                                variant="neutral"
                                label={
                                  entry.analysis.crop_recommendation && cropEligible(frame)
                                    ? t('designer.batch.cropReady')
                                    : t('designer.batch.lookOnly')
                                }
                              />
                            </>
                          )}
                          {entry?.error && (
                            <Badge variant="error" label={t('designer.batch.error')} />
                          )}
                        </HStack>
                        {entry?.analysis && (
                          <Text type="supporting" color="secondary" maxLines={2}>
                            {entry.analysis.reason}
                          </Text>
                        )}
                        {entry?.error && (
                          <Text type="supporting" color="secondary">
                            {entry.error}
                          </Text>
                        )}
                      </VStack>
                      {entry?.analysis ? (
                        <CheckboxInput
                          label={t('designer.batch.frame', { index: frame.position + 1 })}
                          isLabelHidden
                          value={entry.isSelected}
                          onChange={(checked) => toggle(frame.id, checked)}
                        />
                      ) : isAnalyzing ? (
                        <Skeleton width={72} height={24} />
                      ) : null}
                    </HStack>
                  </Card>
                );
              })}
            </VStack>

            <HStack justify="end" gap={2} wrap="wrap">
              <Button label={t('designer.batch.close')} variant="secondary" onClick={onClose} />
              <Button
                label={t('designer.batch.apply')}
                variant="primary"
                isDisabled={selected.length === 0}
                onClick={applySelected}
              />
            </HStack>
          </>
        )}
      </VStack>
    </Dialog>
  );
}
