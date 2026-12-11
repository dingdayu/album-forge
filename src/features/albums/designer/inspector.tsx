'use client';

import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon } from '@/components/studio-icon';
import type {
  AlbumDetail,
  AlbumPageDetail,
  FrameDetail,
  TextAlignment,
  TextDetail,
} from '@/lib/albums/types';
import type { AssetSummary } from '@/lib/assets/types';
import { wrapText } from '@/lib/text/wrap';

import { clampFrameToPage, framePhotoSizeMm, roundMm, type NormalizedRect } from './geometry';

export interface InspectorProps {
  album: AlbumDetail;
  page: AlbumPageDetail;
  frame: FrameDetail | null;
  asset: AssetSummary | null;
  onCommitRect: (rect: NormalizedRect) => void;
  onPatchFrame: (patch: Partial<FrameDetail>) => void;
  onRemovePhoto: () => void;
  onProof: () => void;
  onEditPhoto: () => void;
  onAddText: () => void;
  onPatchText: (textId: string, patch: Partial<TextDetail>) => void;
  onRemoveText: (textId: string) => void;
}

export interface TextTypography {
  fontSizeMm: number;
  color: string;
  fontFamily: string;
  lineHeight: number;
}

/** CSS font stacks shared with the canvas and print renderer. */
export const TEXT_FONT_STACKS = {
  maShanZheng: 'Ma Shan Zheng, LXGW WenKai, Kaiti SC, serif',
  smileySans: 'Smiley Sans, Smiley Sans Oblique, Helvetica Neue, sans-serif',
  lxgw: 'LXGW WenKai, Kaiti SC, serif',
  sans: 'Helvetica, Arial, sans-serif',
  serif: 'Songti SC, SimSun, serif',
} as const;

const FALLBACK_TEXT_TYPOGRAPHY: TextTypography = {
  fontSizeMm: 3.2,
  color: '#5b4a3a',
  fontFamily: TEXT_FONT_STACKS.sans,
  lineHeight: 1.2,
};

/** Typography used for newly added text elements. */
export const DEFAULT_TEXT_TYPOGRAPHY: TextTypography = {
  fontSizeMm: 5,
  color: '#3f2f22',
  fontFamily: TEXT_FONT_STACKS.maShanZheng,
  lineHeight: 1.2,
};

export function readTextTypography(value: unknown): TextTypography {
  if (typeof value !== 'object' || value === null) return FALLBACK_TEXT_TYPOGRAPHY;
  const record = value as Record<string, unknown>;
  return {
    fontSizeMm:
      typeof record.fontSizeMm === 'number' && record.fontSizeMm > 0
        ? record.fontSizeMm
        : FALLBACK_TEXT_TYPOGRAPHY.fontSizeMm,
    color: typeof record.color === 'string' ? record.color : FALLBACK_TEXT_TYPOGRAPHY.color,
    fontFamily:
      typeof record.fontFamily === 'string'
        ? record.fontFamily
        : FALLBACK_TEXT_TYPOGRAPHY.fontFamily,
    lineHeight:
      typeof record.lineHeight === 'number' && record.lineHeight > 0
        ? record.lineHeight
        : FALLBACK_TEXT_TYPOGRAPHY.lineHeight,
  };
}

const ALIGNMENTS: TextAlignment[] = ['left', 'center', 'right'];

function mmValue(normalized: number, totalMm: number): number {
  return roundMm(normalized * totalMm);
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

export function Inspector({
  album,
  page,
  frame,
  asset,
  onCommitRect,
  onPatchFrame,
  onRemovePhoto,
  onProof,
  onEditPhoto,
  onAddText,
  onPatchText,
  onRemoveText,
}: InspectorProps) {
  const { t } = useI18n();
  const pageWidth = page.pageWidthMm;
  const pageHeight = page.pageHeightMm;

  const textFontOptions = [
    { value: TEXT_FONT_STACKS.maShanZheng, label: t('designer.text.font.maShanZheng') },
    { value: TEXT_FONT_STACKS.smileySans, label: t('designer.text.font.smileySans') },
    { value: TEXT_FONT_STACKS.lxgw, label: t('designer.text.font.lxgw') },
    { value: TEXT_FONT_STACKS.sans, label: t('designer.text.font.sans') },
    { value: TEXT_FONT_STACKS.serif, label: t('designer.text.font.serif') },
  ];

  const alignmentOptions = ALIGNMENTS.map((value) => ({
    value,
    label: t(`designer.text.align.${value}`),
  }));

  if (!frame) {
    return (
      <VStack gap={4}>
        <VStack gap={1}>
          <Text type="label" color="accent">
            {t('designer.inspector.page')}
          </Text>
          <Text weight="semibold">{t('designer.pages.page', { number: page.position + 1 })}</Text>
          <Text type="supporting" color="secondary">
            {t('designer.inspector.selectFrame')}
          </Text>
        </VStack>

        <List hasDividers density="compact">
          <ListItem
            label={t('designer.inspector.pageSize')}
            endContent={
              <Text type="code">
                {Math.round(pageWidth)} × {Math.round(pageHeight)} mm
              </Text>
            }
          />
          <ListItem
            label={t('designer.inspector.dpi')}
            endContent={<Text type="code">{album.dpi}</Text>}
          />
          <ListItem
            label={t('designer.inspector.template')}
            endContent={
              <Text type="code">{page.templateSlug ?? t('designer.templates.blank')}</Text>
            }
          />
          <ListItem
            label={t('designer.inspector.bleed')}
            endContent={<Text type="code">{roundMm(album.bleedMm)} mm</Text>}
          />
          <ListItem
            label={t('designer.inspector.safeMargin')}
            endContent={<Text type="code">{roundMm(album.safeMarginMm)} mm</Text>}
          />
          <ListItem
            label={t('designer.inspector.frames')}
            endContent={<Text type="code">{page.frames.length}</Text>}
          />
        </List>

        <VStack gap={3}>
          <HStack justify="between" vAlign="center" gap={2}>
            <Text type="label" color="accent">
              {t('designer.text.title')}
            </Text>
            <Button
              label={t('designer.text.add')}
              variant="secondary"
              size="sm"
              icon={<StudioIcon name="plus" />}
              onClick={onAddText}
            />
          </HStack>

          {page.texts.length === 0 ? (
            <Text type="supporting" color="secondary">
              {t('designer.text.empty')}
            </Text>
          ) : (
            <VStack gap={3}>
              {page.texts.map((text) => {
                const typography = readTextTypography(text.typography);
                const fontOptions = textFontOptions.some(
                  (option) => option.value === typography.fontFamily,
                )
                  ? textFontOptions
                  : [
                      ...textFontOptions,
                      { value: typography.fontFamily, label: typography.fontFamily },
                    ];

                const patchTypography = (patch: Partial<TextTypography>): void => {
                  onPatchText(text.id, {
                    typography: { ...typography, ...patch },
                  });
                };

                const boxWidth = text.width ?? 1;
                const widthMm = boxWidth * pageWidth;
                const wrappedLines = wrapText(text.content, {
                  widthMm,
                  fontSizeMm: typography.fontSizeMm,
                });
                const boxHeight =
                  (wrappedLines.length * typography.fontSizeMm * typography.lineHeight) /
                  pageHeight;
                const positionX = text.positionX ?? 0;
                const positionY = text.positionY ?? 0;
                const xCenter = (1 - boxWidth) / 2;
                const xRight = 1 - boxWidth;
                const yMiddle = (1 - boxHeight) / 2;
                const yBottom = 1 - boxHeight;
                const xChoice =
                  Math.abs(positionX) < 0.005
                    ? 'left'
                    : Math.abs(positionX - xCenter) < 0.005
                      ? 'center'
                      : Math.abs(positionX - xRight) < 0.005
                        ? 'right'
                        : 'custom';
                const yChoice =
                  Math.abs(positionY) < 0.005
                    ? 'top'
                    : Math.abs(positionY - yMiddle) < 0.005
                      ? 'middle'
                      : Math.abs(positionY - yBottom) < 0.005
                        ? 'bottom'
                        : 'custom';

                return (
                  <Card key={text.id} variant="muted" padding={3}>
                    <VStack gap={2}>
                      <TextInput
                        label={t('designer.text.content')}
                        size="sm"
                        value={text.content}
                        onChange={(value) => onPatchText(text.id, { content: value })}
                      />
                      <Grid columns={{ minWidth: 110, max: 2 }} gap={2}>
                        <Selector
                          label={t('designer.text.font')}
                          size="sm"
                          options={fontOptions}
                          value={typography.fontFamily}
                          onChange={(value) => {
                            if (value) patchTypography({ fontFamily: value });
                          }}
                        />
                        <NumberInput
                          label={t('designer.text.size')}
                          size="sm"
                          value={roundTenth(typography.fontSizeMm)}
                          min={1}
                          max={50}
                          step={0.5}
                          units={t('designer.inspector.mm')}
                          onChange={(value) => patchTypography({ fontSizeMm: value })}
                        />
                        <TextInput
                          label={t('designer.text.color')}
                          size="sm"
                          value={typography.color}
                          onChange={(value) => patchTypography({ color: value })}
                        />
                        <NumberInput
                          label={t('designer.text.lineHeight')}
                          size="sm"
                          value={roundTenth(typography.lineHeight)}
                          min={0.8}
                          max={3}
                          step={0.1}
                          onChange={(value) => patchTypography({ lineHeight: value })}
                        />
                        <NumberInput
                          label={t('designer.text.width')}
                          size="sm"
                          value={roundTenth(widthMm)}
                          min={10}
                          max={roundMm(pageWidth)}
                          step={1}
                          units={t('designer.inspector.mm')}
                          onChange={(value) =>
                            onPatchText(text.id, {
                              width: Math.min(1, Math.max(10 / pageWidth, value / pageWidth)),
                            })
                          }
                        />
                      </Grid>
                      <Grid columns={{ minWidth: 140, max: 2 }} gap={2}>
                        <Selector
                          label={t('designer.text.pageX')}
                          size="sm"
                          options={[
                            { value: 'left', label: t('designer.text.align.left') },
                            { value: 'center', label: t('designer.text.align.center') },
                            { value: 'right', label: t('designer.text.align.right') },
                            { value: 'custom', label: t('designer.text.position.custom') },
                          ]}
                          value={xChoice}
                          onChange={(value) => {
                            if (value === 'left') onPatchText(text.id, { positionX: 0 });
                            if (value === 'center') onPatchText(text.id, { positionX: xCenter });
                            if (value === 'right') onPatchText(text.id, { positionX: xRight });
                          }}
                        />
                        <Selector
                          label={t('designer.text.pageY')}
                          size="sm"
                          options={[
                            { value: 'top', label: t('designer.text.pageY.top') },
                            { value: 'middle', label: t('designer.text.pageY.middle') },
                            { value: 'bottom', label: t('designer.text.pageY.bottom') },
                            { value: 'custom', label: t('designer.text.position.custom') },
                          ]}
                          value={yChoice}
                          onChange={(value) => {
                            if (value === 'top') onPatchText(text.id, { positionY: 0 });
                            if (value === 'middle') onPatchText(text.id, { positionY: yMiddle });
                            if (value === 'bottom') onPatchText(text.id, { positionY: yBottom });
                          }}
                        />
                      </Grid>
                      <HStack justify="between" vAlign="end" gap={2}>
                        <Selector
                          label={t('designer.text.alignment')}
                          size="sm"
                          width={160}
                          options={alignmentOptions}
                          value={text.alignment ?? 'center'}
                          onChange={(value) => {
                            if (value === 'left' || value === 'center' || value === 'right') {
                              onPatchText(text.id, { alignment: value });
                            }
                          }}
                        />
                        <Button
                          label={t('designer.text.delete')}
                          variant="ghost"
                          size="sm"
                          isIconOnly
                          tooltip={t('designer.text.delete')}
                          icon={<StudioIcon name="trash" />}
                          onClick={() => onRemoveText(text.id)}
                        />
                      </HStack>
                    </VStack>
                  </Card>
                );
              })}
            </VStack>
          )}
        </VStack>
      </VStack>
    );
  }

  const photoSize = framePhotoSizeMm(frame, pageWidth, pageHeight);

  function commitAxis(axis: 'x' | 'y' | 'width' | 'height', value: number): void {
    const next: NormalizedRect = {
      x: frame?.x ?? 0,
      y: frame?.y ?? 0,
      width: frame?.width ?? 1,
      height: frame?.height ?? 1,
    };

    if (axis === 'x' || axis === 'y') {
      const total = axis === 'x' ? pageWidth : pageHeight;
      next[axis] = value / total;
    } else {
      const total = axis === 'width' ? pageWidth : pageHeight;
      next[axis] = value / total;
    }

    onCommitRect(clampFrameToPage(next));
  }

  return (
    <VStack gap={4}>
      <HStack justify="between" vAlign="start" gap={2}>
        <VStack gap={1}>
          <Text type="label" color="accent">
            {t('designer.inspector.frame')}
          </Text>
          <Text weight="semibold">
            {t('designer.inspector.frameTitle', { index: frame.position + 1 })}
          </Text>
        </VStack>
        <Button
          label={t('designer.inspector.removePhoto')}
          variant="ghost"
          size="sm"
          isIconOnly
          tooltip={t('designer.inspector.removePhoto')}
          icon={<StudioIcon name="trash" />}
          isDisabled={!frame.assetId}
          onClick={onRemovePhoto}
        />
      </HStack>

      <VStack gap={2}>
        <Text type="supporting" color="secondary">
          {t('designer.inspector.position')}
        </Text>
        <Grid columns={{ minWidth: 110, max: 2 }} gap={2}>
          <NumberInput
            label={t('designer.inspector.x')}
            value={mmValue(frame.x, pageWidth)}
            onChange={(value) => commitAxis('x', value)}
            min={0}
            max={Math.max(0, pageWidth - frame.width * pageWidth)}
            step={0.5}
            units={t('designer.inspector.mm')}
          />
          <NumberInput
            label={t('designer.inspector.y')}
            value={mmValue(frame.y, pageHeight)}
            onChange={(value) => commitAxis('y', value)}
            min={0}
            max={Math.max(0, pageHeight - frame.height * pageHeight)}
            step={0.5}
            units={t('designer.inspector.mm')}
          />
          <NumberInput
            label={t('designer.inspector.width')}
            value={mmValue(frame.width, pageWidth)}
            onChange={(value) => commitAxis('width', value)}
            min={10}
            max={Math.max(10, pageWidth - frame.x * pageWidth)}
            step={0.5}
            units={t('designer.inspector.mm')}
          />
          <NumberInput
            label={t('designer.inspector.height')}
            value={mmValue(frame.height, pageHeight)}
            onChange={(value) => commitAxis('height', value)}
            min={10}
            max={Math.max(10, pageHeight - frame.y * pageHeight)}
            step={0.5}
            units={t('designer.inspector.mm')}
          />
        </Grid>
      </VStack>

      <CheckboxInput
        label={t('designer.inspector.locked')}
        value={frame.locked ?? false}
        onChange={(checked) => onPatchFrame({ locked: checked })}
      />

      <Card variant="muted" padding={3}>
        <VStack gap={2}>
          <Text type="supporting" color="secondary">
            {t('designer.inspector.asset')}
          </Text>
          {asset ? (
            <>
              <AspectRatio ratio={4 / 3} fit="cover">
                <img src={asset.thumbnailUrl} alt={asset.filename} />
              </AspectRatio>
              <Text type="supporting" maxLines={1}>
                {asset.filename}
              </Text>
              <Text type="supporting" color="secondary">
                {t('designer.inspector.photoSize')}: {photoSize.width} × {photoSize.height} mm
              </Text>
            </>
          ) : (
            <Text type="supporting" color="secondary">
              {t('designer.inspector.choosePhoto')}
            </Text>
          )}
        </VStack>
      </Card>

      <VStack gap={2}>
        <Button
          label={t('designer.edit.action')}
          variant="primary"
          icon={<StudioIcon name="crop" />}
          isDisabled={!frame.assetId}
          onClick={onEditPhoto}
        />
        <Button
          label={t('designer.proof.action')}
          variant="secondary"
          icon={<StudioIcon name="eye" />}
          isDisabled={!frame.assetId}
          onClick={onProof}
        />
      </VStack>
    </VStack>
  );
}
