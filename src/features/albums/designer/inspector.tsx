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
import { parseRichText, wrapRichText } from '@/lib/text/rich-text';
import {
  TEXT_FONT_STACKS,
  effectiveFontSizeMm,
  inlineFontScale,
  readTextTypography,
  type TextTypography,
} from '@/lib/text/typography';

import { clampFrameToPage, framePhotoSizeMm, roundMm, type NormalizedRect } from './geometry';
import type { ZOrderMode } from './z-order';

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
  onReorderFrame: (frameId: string, mode: ZOrderMode) => void;
  onReorderText: (textId: string, mode: ZOrderMode) => void;
}

export {
  DEFAULT_TEXT_TYPOGRAPHY,
  FALLBACK_TEXT_TYPOGRAPHY,
  TEXT_FONT_STACKS,
  readTextTypography,
} from '@/lib/text/typography';
export type { TextTypography } from '@/lib/text/typography';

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
  onReorderFrame,
  onReorderText,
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
                const storedHeightMm = text.height != null ? text.height * pageHeight : null;
                const effectiveSizeMm = effectiveFontSizeMm(
                  typography,
                  text.content,
                  widthMm,
                  storedHeightMm ?? pageHeight * 0.1,
                );
                const inlineScale = inlineFontScale(typography, effectiveSizeMm);
                const wrappedLines = wrapRichText(parseRichText(text.content), {
                  widthMm,
                  fontSizeMm: effectiveSizeMm,
                  lineHeight: typography.lineHeight,
                  sizeScale: inlineScale,
                });
                const contentHeightMm = Math.max(
                  effectiveSizeMm,
                  wrappedLines.reduce((total, line) => total + line.heightMm, 0),
                );
                const boxHeightMm = storedHeightMm ?? contentHeightMm;
                const boxHeight = boxHeightMm / pageHeight;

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
                      <Text type="supporting" color="secondary">
                        {t('designer.text.richHint')}
                      </Text>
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
                          value={roundTenth(effectiveSizeMm)}
                          min={1}
                          max={50}
                          step={0.5}
                          units={t('designer.inspector.mm')}
                          isDisabled={typography.autoFit}
                          onChange={(value) =>
                            patchTypography({ fontSizeMm: value, autoFit: false })
                          }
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
                          max={roundMm(Math.max(10, (1 - positionX) * pageWidth))}
                          step={1}
                          units={t('designer.inspector.mm')}
                          onChange={(value) =>
                            onPatchText(text.id, {
                              width: Math.min(
                                1 - positionX,
                                Math.max(10 / pageWidth, value / pageWidth),
                              ),
                            })
                          }
                        />
                        <NumberInput
                          label={t('designer.text.height')}
                          size="sm"
                          value={roundTenth(boxHeightMm)}
                          min={10}
                          max={roundMm(Math.max(10, (1 - positionY) * pageHeight))}
                          step={1}
                          units={t('designer.inspector.mm')}
                          onChange={(value) =>
                            onPatchText(text.id, {
                              height: Math.min(
                                1 - positionY,
                                Math.max(10 / pageHeight, value / pageHeight),
                              ),
                            })
                          }
                        />
                      </Grid>
                      <HStack gap={3} wrap="wrap">
                        <CheckboxInput
                          label={t('designer.text.bold')}
                          value={typography.bold}
                          onChange={(value) => patchTypography({ bold: value })}
                        />
                        <CheckboxInput
                          label={t('designer.text.italic')}
                          value={typography.italic}
                          onChange={(value) => patchTypography({ italic: value })}
                        />
                        <CheckboxInput
                          label={t('designer.text.autoFit')}
                          value={typography.autoFit}
                          onChange={(value) =>
                            patchTypography({
                              autoFit: value,
                              ...(value ? {} : { fontSizeMm: effectiveSizeMm }),
                            })
                          }
                        />
                      </HStack>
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
                            if (value === 'left')
                              onPatchText(text.id, {
                                positionX: 0,
                                width: Math.min(boxWidth, 1),
                              });
                            if (value === 'center')
                              onPatchText(text.id, {
                                positionX: xCenter,
                                width: Math.min(boxWidth, 1 - xCenter),
                              });
                            if (value === 'right')
                              onPatchText(text.id, {
                                positionX: xRight,
                                width: Math.min(boxWidth, 1 - xRight),
                              });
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
                            if (value === 'top')
                              onPatchText(text.id, {
                                positionY: 0,
                                height: Math.min(boxHeight, 1),
                              });
                            if (value === 'middle')
                              onPatchText(text.id, {
                                positionY: yMiddle,
                                height: Math.min(boxHeight, 1 - yMiddle),
                              });
                            if (value === 'bottom')
                              onPatchText(text.id, {
                                positionY: yBottom,
                                height: Math.min(boxHeight, 1 - yBottom),
                              });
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
                      <HStack gap={1} vAlign="center" wrap="wrap">
                        <Text type="label" color="accent">
                          {t('designer.zorder.title')}
                        </Text>
                        <Button
                          label={t('designer.zorder.front')}
                          variant="ghost"
                          size="sm"
                          onClick={() => onReorderText(text.id, 'front')}
                        />
                        <Button
                          label={t('designer.zorder.forward')}
                          variant="ghost"
                          size="sm"
                          onClick={() => onReorderText(text.id, 'forward')}
                        />
                        <Button
                          label={t('designer.zorder.backward')}
                          variant="ghost"
                          size="sm"
                          onClick={() => onReorderText(text.id, 'backward')}
                        />
                        <Button
                          label={t('designer.zorder.back')}
                          variant="ghost"
                          size="sm"
                          onClick={() => onReorderText(text.id, 'back')}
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

      <HStack gap={3} wrap="wrap" vAlign="end">
        <Selector
          label={t('designer.inspector.fit')}
          width={180}
          options={[
            { value: 'cover', label: t('designer.inspector.fit.cover') },
            { value: 'contain', label: t('designer.inspector.fit.contain') },
          ]}
          value={frame.fit ?? 'cover'}
          onChange={(value) => {
            if (value === 'cover' || value === 'contain') onPatchFrame({ fit: value });
          }}
        />
        <CheckboxInput
          label={t('designer.inspector.locked')}
          value={frame.locked ?? false}
          onChange={(checked) => onPatchFrame({ locked: checked })}
        />
      </HStack>

      <HStack gap={1} vAlign="center" wrap="wrap">
        <Text type="label" color="accent">
          {t('designer.zorder.title')}
        </Text>
        <Button
          label={t('designer.zorder.front')}
          variant="ghost"
          size="sm"
          isDisabled={frame.locked}
          onClick={() => onReorderFrame(frame.id, 'front')}
        />
        <Button
          label={t('designer.zorder.forward')}
          variant="ghost"
          size="sm"
          isDisabled={frame.locked}
          onClick={() => onReorderFrame(frame.id, 'forward')}
        />
        <Button
          label={t('designer.zorder.backward')}
          variant="ghost"
          size="sm"
          isDisabled={frame.locked}
          onClick={() => onReorderFrame(frame.id, 'backward')}
        />
        <Button
          label={t('designer.zorder.back')}
          variant="ghost"
          size="sm"
          isDisabled={frame.locked}
          onClick={() => onReorderFrame(frame.id, 'back')}
        />
      </HStack>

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
