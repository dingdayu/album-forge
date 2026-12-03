'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack } from '@astryxdesign/core/HStack';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Slider } from '@astryxdesign/core/Slider';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { albumsApi } from '@/features/albums/api';
import { StudioIcon } from '@/components/studio-icon';
import type { FrameDetail } from '@/lib/albums/types';
import type { AssetDetail } from '@/lib/assets/types';
import type { PhotoAnalysis } from '@/lib/ai/schemas';
import { ApiError } from '@/lib/api/client';
import { defaultEditRecipe, type EditRecipeV1, type LookPreset } from '@/lib/edit/recipe';
import { canApplySuggestedCrop, recipeFromAnalysis } from '@/lib/edit/enhance';
import { fitCropToFrame, type PreviewCrop } from '@/lib/edit/preview';

import { RecipePreview } from './recipe-preview';
import { isNeutralRecipe, readFrameRecipe } from './recipe-utils';

const LOOK_PRESETS: LookPreset[] = ['natural', 'warm', 'cool', 'film', 'vivid', 'mono'];

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function normalizeCrop(crop: PreviewCrop): PreviewCrop {
  const width = clamp(crop.width, 0.1, 1);
  const height = clamp(crop.height, 0.1, 1);
  return {
    x: clamp(crop.x, 0, 1 - width),
    y: clamp(crop.y, 0, 1 - height),
    width,
    height,
  };
}

function initialRecipe(frame: FrameDetail, asset: AssetDetail, targetAspect: number): EditRecipeV1 {
  const stored = readFrameRecipe(frame.recipe);
  if (stored) {
    return stored;
  }
  const base = defaultEditRecipe();
  if (!asset.widthPx || !asset.heightPx) {
    return base;
  }
  return {
    ...base,
    crop: fitCropToFrame({
      imageWidth: asset.widthPx,
      imageHeight: asset.heightPx,
      rotation: base.rotation,
      targetAspect,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    }),
  };
}

function percent(value: number): string {
  return `${Math.round(value * 100)}`;
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function PhotoEditorDialog({
  frame,
  asset,
  pageWidthMm,
  pageHeightMm,
  onSave,
  onProof,
  onClose,
}: {
  frame: FrameDetail;
  asset: AssetDetail;
  pageWidthMm: number;
  pageHeightMm: number;
  onSave: (recipe: EditRecipeV1 | null) => void;
  onProof: (recipe: EditRecipeV1) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const padding = Math.max(0, frame.paddingMm ?? 0);
  const openingWidth = Math.max(1, frame.width * pageWidthMm - padding * 2);
  const openingHeight = Math.max(1, frame.height * pageHeightMm - padding * 2);
  const targetAspect = openingWidth / openingHeight;
  const [recipe, setRecipe] = useState<EditRecipeV1>(() =>
    initialRecipe(frame, asset, targetAspect),
  );
  const [analysis, setAnalysis] = useState<PhotoAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [wasApplied, setWasApplied] = useState(false);
  const [cropSkipped, setCropSkipped] = useState(false);

  const imageWidth = asset.widthPx ?? openingWidth;
  const imageHeight = asset.heightPx ?? openingHeight;
  const crop = normalizeCrop(recipe.crop);
  const previewAspect =
    (crop.width * (recipe.rotation === 90 || recipe.rotation === 270 ? imageHeight : imageWidth)) /
    (crop.height * (recipe.rotation === 90 || recipe.rotation === 270 ? imageWidth : imageHeight));

  function updateCrop(patch: Partial<PreviewCrop>): void {
    setRecipe((current) => ({
      ...current,
      crop: normalizeCrop({ ...current.crop, ...patch }),
    }));
  }

  function updateLook(patch: Partial<EditRecipeV1['look']>): void {
    setRecipe((current) => ({ ...current, look: { ...current.look, ...patch } }));
  }

  function fitCrop(): void {
    setRecipe((current) => ({
      ...current,
      crop: fitCropToFrame({
        imageWidth,
        imageHeight,
        rotation: current.rotation,
        targetAspect,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
      }),
    }));
  }

  async function runAnalysis(): Promise<void> {
    setIsAnalyzing(true);
    setAnalysisError(null);
    setWasApplied(false);
    try {
      const result = await albumsApi.analyzeAsset(asset.id);
      setAnalysis(result.analysis);
    } catch (error) {
      setAnalysisError(
        error instanceof ApiError && error.status === 503
          ? t('designer.enhance.notConfigured')
          : error instanceof ApiError
            ? error.message
            : t('designer.enhance.error'),
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  function applySuggestion(): void {
    if (!analysis) return;
    const canApplyCrop = canApplySuggestedCrop(recipe) && analysis.crop_recommendation !== null;
    setRecipe((current) => recipeFromAnalysis(current, analysis));
    setCropSkipped(!canApplyCrop && analysis.crop_recommendation !== null);
    setWasApplied(true);
  }

  function setRotation(rotation: EditRecipeV1['rotation']): void {
    setRecipe((current) => ({
      ...current,
      rotation,
      crop: fitCropToFrame({
        imageWidth,
        imageHeight,
        rotation,
        targetAspect,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
      }),
    }));
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => !open && onClose()}
      width={1120}
      maxHeight="92dvh"
      padding={4}
    >
      <VStack gap={4}>
        <DialogHeader
          title={t('designer.edit.title')}
          subtitle={t('designer.edit.subtitle')}
          onOpenChange={(open) => !open && onClose()}
        />

        <HStack gap={4} align="start" wrap="wrap">
          <VStack gap={2} width={600} maxWidth="100%">
            <Card variant="muted" padding={3}>
              <AspectRatio ratio={Math.max(0.1, previewAspect)}>
                <RecipePreview
                  assetId={asset.id}
                  assetWidth={imageWidth}
                  assetHeight={imageHeight}
                  recipe={recipe}
                />
              </AspectRatio>
            </Card>
            <Text type="supporting" color="secondary">
              {t('designer.edit.cropHint')}
            </Text>
          </VStack>

          <VStack gap={4} width={420} maxWidth="100%" isScrollable height="68dvh">
            <Card variant="muted" padding={3}>
              <VStack gap={2}>
                <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
                  <Text type="label" color="accent">
                    {t('designer.enhance.title')}
                  </Text>
                  {wasApplied && <Badge variant="success" label={t('designer.enhance.applied')} />}
                </HStack>
                <Text type="supporting" color="secondary">
                  {t('designer.enhance.description')}
                </Text>
                {analysisError && (
                  <Banner
                    status="error"
                    title={t('designer.enhance.error')}
                    description={analysisError}
                  />
                )}
                {analysis ? (
                  <>
                    <HStack gap={1} wrap="wrap">
                      <Badge
                        variant="info"
                        label={t('designer.enhance.scene', {
                          scene: t(`designer.scene.${analysis.scene}` as const),
                        })}
                      />
                      <Badge
                        variant="neutral"
                        label={
                          analysis.face_count === 1
                            ? t('designer.enhance.facesOne', { count: analysis.face_count })
                            : t('designer.enhance.faces', { count: analysis.face_count })
                        }
                      />
                      <Badge
                        variant="neutral"
                        label={t('designer.enhance.confidence', {
                          value: Math.round(analysis.confidence * 100),
                        })}
                      />
                      <Badge
                        variant="neutral"
                        label={t(`designer.look.${analysis.recommended_look.preset}` as const)}
                      />
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {analysis.reason}
                    </Text>
                    {cropSkipped && (
                      <Text type="supporting" color="secondary">
                        {t('designer.enhance.cropSkipped')}
                      </Text>
                    )}
                    <HStack gap={2} wrap="wrap">
                      <Button
                        label={t('designer.enhance.apply')}
                        variant="primary"
                        size="sm"
                        onClick={applySuggestion}
                      />
                      <Button
                        label={t('designer.enhance.action')}
                        variant="ghost"
                        size="sm"
                        isLoading={isAnalyzing}
                        onClick={() => void runAnalysis()}
                      />
                    </HStack>
                  </>
                ) : (
                  <Button
                    label={
                      isAnalyzing ? t('designer.enhance.analyzing') : t('designer.enhance.action')
                    }
                    variant="secondary"
                    size="sm"
                    icon={<StudioIcon name="sparkles" />}
                    isLoading={isAnalyzing}
                    onClick={() => void runAnalysis()}
                  />
                )}
              </VStack>
            </Card>

            <VStack gap={3}>
              <Text type="label" color="accent">
                {t('designer.edit.geometry')}
              </Text>
              <Text type="supporting" color="secondary">
                {t('designer.edit.rotation')}
              </Text>
              <SegmentedControl
                label={t('designer.edit.rotation')}
                value={String(recipe.rotation)}
                onChange={(value: string) => setRotation(Number(value) as EditRecipeV1['rotation'])}
              >
                {[0, 90, 180, 270].map((degrees) => (
                  <SegmentedControlItem
                    key={degrees}
                    value={String(degrees)}
                    label={t('designer.edit.rotationValue', { degrees })}
                  />
                ))}
              </SegmentedControl>
              <HStack gap={3} wrap="wrap">
                <CheckboxInput
                  label={t('designer.edit.flipHorizontal')}
                  value={recipe.flipHorizontal}
                  onChange={(checked) =>
                    setRecipe((current) => ({ ...current, flipHorizontal: checked }))
                  }
                />
                <CheckboxInput
                  label={t('designer.edit.flipVertical')}
                  value={recipe.flipVertical}
                  onChange={(checked) =>
                    setRecipe((current) => ({ ...current, flipVertical: checked }))
                  }
                />
              </HStack>
              <Button
                label={t('designer.edit.fit')}
                variant="secondary"
                size="sm"
                icon={<StudioIcon name="crop" />}
                onClick={fitCrop}
              />
            </VStack>

            <Divider variant="subtle" />

            <VStack gap={3}>
              <Text type="label" color="accent">
                {t('designer.edit.crop')}
              </Text>
              <Slider
                label={t('designer.edit.cropX')}
                value={crop.x}
                onChange={(value: number) => updateCrop({ x: value })}
                min={0}
                max={Math.max(0, 1 - crop.width)}
                step={0.005}
                valueDisplay="text"
                formatValue={(value) => t('designer.edit.percent', { value: percent(value) })}
              />
              <Slider
                label={t('designer.edit.cropY')}
                value={crop.y}
                onChange={(value: number) => updateCrop({ y: value })}
                min={0}
                max={Math.max(0, 1 - crop.height)}
                step={0.005}
                valueDisplay="text"
                formatValue={(value) => t('designer.edit.percent', { value: percent(value) })}
              />
              <Slider
                label={t('designer.edit.cropWidth')}
                value={crop.width}
                onChange={(value: number) => updateCrop({ width: value })}
                min={0.1}
                max={1}
                step={0.005}
                valueDisplay="text"
                formatValue={(value) => t('designer.edit.percent', { value: percent(value) })}
              />
              <Slider
                label={t('designer.edit.cropHeight')}
                value={crop.height}
                onChange={(value: number) => updateCrop({ height: value })}
                min={0.1}
                max={1}
                step={0.005}
                valueDisplay="text"
                formatValue={(value) => t('designer.edit.percent', { value: percent(value) })}
              />
            </VStack>

            <Divider variant="subtle" />

            <VStack gap={3}>
              <Text type="label" color="accent">
                {t('designer.edit.look')}
              </Text>
              <Selector
                label={t('designer.edit.preset')}
                options={LOOK_PRESETS.map((preset) => ({
                  value: preset,
                  label: t(`designer.look.${preset}` as const),
                }))}
                value={recipe.look.preset}
                onChange={(value: string) => {
                  if (value) updateLook({ preset: value as LookPreset });
                }}
              />
              <Slider
                label={t('designer.edit.exposure')}
                value={recipe.look.exposure}
                onChange={(value: number) => updateLook({ exposure: value })}
                min={-2}
                max={2}
                step={0.05}
                valueDisplay="text"
                formatValue={(value) => `${value > 0 ? '+' : ''}${value.toFixed(2)} EV`}
              />
              <Slider
                label={t('designer.edit.contrast')}
                value={recipe.look.contrast}
                onChange={(value: number) => updateLook({ contrast: value })}
                min={-100}
                max={100}
                step={1}
                valueDisplay="text"
                formatValue={signed}
              />
              <Slider
                label={t('designer.edit.saturation')}
                value={recipe.look.saturation}
                onChange={(value: number) => updateLook({ saturation: value })}
                min={-100}
                max={100}
                step={1}
                valueDisplay="text"
                formatValue={signed}
              />
              <Slider
                label={t('designer.edit.temperature')}
                value={recipe.look.temperature}
                onChange={(value: number) => updateLook({ temperature: value })}
                min={-100}
                max={100}
                step={1}
                valueDisplay="text"
                formatValue={signed}
              />
              <Slider
                label={t('designer.edit.tint')}
                value={recipe.look.tint}
                onChange={(value: number) => updateLook({ tint: value })}
                min={-100}
                max={100}
                step={1}
                valueDisplay="text"
                formatValue={signed}
              />
              <Slider
                label={t('designer.edit.sharpen')}
                value={recipe.look.sharpen}
                onChange={(value: number) => updateLook({ sharpen: value })}
                min={0}
                max={100}
                step={1}
                valueDisplay="text"
                formatValue={(value) => String(Math.round(value))}
              />
            </VStack>
          </VStack>
        </HStack>

        <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
          <Button
            label={t('designer.edit.reset')}
            variant="ghost"
            onClick={() => setRecipe(defaultEditRecipe())}
          />
          <HStack gap={2} wrap="wrap">
            <Button label={t('designer.edit.cancel')} variant="secondary" onClick={onClose} />
            <Button
              label={t('designer.edit.proof')}
              variant="secondary"
              icon={<StudioIcon name="eye" />}
              onClick={() => onProof(recipe)}
            />
            <Button
              label={t('designer.edit.save')}
              variant="primary"
              onClick={() => {
                onSave(isNeutralRecipe(recipe) ? null : recipe);
                onClose();
              }}
            />
          </HStack>
        </HStack>
      </VStack>
    </Dialog>
  );
}
