'use client';

import { useRef, useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { cssFilterForLook } from '@/lib/edit/preview';
import { parseRichText, wrapRichText } from '@/lib/text/rich-text';
import {
  effectiveFontSizeMm,
  inlineFontScale,
  readTextTypography,
  sortTextsByZ,
} from '@/lib/text/typography';
import type { AlbumPageDetail, FrameDetail, TextDetail } from '@/lib/albums/types';

import {
  MIN_FRAME_MM,
  frameRect,
  moveRect,
  recipeDimensions,
  recipeImageTransform,
  rectsIntersect,
  resizeRect,
  type NormalizedRect,
} from './geometry';
import { isNeutralRecipe, readFrameRecipe } from './recipe-utils';
import { snapBoxToTargets, snapEdge, type BoxMm, type SnapGuide } from './snapping';

interface DragState {
  frameId: string;
  mode: 'move' | 'resize-x' | 'resize-y' | 'resize';
  pointerStart: { x: number; y: number };
  startRect: NormalizedRect;
  currentRect: NormalizedRect;
  guides: SnapGuide[];
}

interface MarqueeState {
  start: { x: number; y: number };
  current: { x: number; y: number };
  additive: boolean;
}

interface TextDragState {
  textId: string;
  mode: 'move' | 'resize-x' | 'resize-y' | 'resize';
  pointerStart: { x: number; y: number };
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  currentX: number;
  currentY: number;
  widthMm: number;
  heightMm: number;
  guides: SnapGuide[];
}

export interface PageCanvasProps {
  page: AlbumPageDetail;
  bleedMm: number;
  safeMarginMm: number;
  selectedFrameId: string | null;
  selectedFrameIds: readonly string[];
  selectedTextId: string | null;
  showPrintMarks: boolean;
  albumName: string;
  assetAspects: ReadonlyMap<string, number>;
  onSelectFrame: (frameId: string | null, additive?: boolean) => void;
  onSelectText: (textId: string | null) => void;
  onCommitFrame: (frameId: string, rect: NormalizedRect) => void;
  onCommitText: (
    textId: string,
    patch: { positionX?: number; positionY?: number; width?: number; height?: number },
  ) => void;
  onMarqueeSelect: (frameIds: string[], additive: boolean) => void;
}

function previewUrl(assetId: string): string {
  // The 2560 px proxy is the composition surface; the proof always uses the
  // original. The endpoint is cached after the first request.
  return `/api/v1/assets/${encodeURIComponent(assetId)}/proxy`;
}

export function PageCanvas({
  page,
  bleedMm,
  safeMarginMm,
  selectedFrameId,
  selectedFrameIds,
  selectedTextId,
  showPrintMarks,
  albumName,
  assetAspects,
  onSelectFrame,
  onSelectText,
  onCommitFrame,
  onCommitText,
  onMarqueeSelect,
}: PageCanvasProps) {
  const { t } = useI18n();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [textDrag, setTextDrag] = useState<TextDragState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);

  const pageWidth = page.pageWidthMm;
  const pageHeight = page.pageHeightMm;
  const minWidth = MIN_FRAME_MM / pageWidth;
  const minHeight = MIN_FRAME_MM / pageHeight;
  const handleSize = Math.max(3, pageWidth * 0.008);
  const strokeWidth = 1;
  const snapThresholdMm = Math.max(2, Math.min(pageWidth, pageHeight) * 0.01);

  function textLayout(text: TextDetail, override?: { widthMm?: number; heightMm?: number }) {
    const typography = readTextTypography(text.typography);
    const widthMm = override?.widthMm ?? (text.width ?? 1) * pageWidth;
    const storedHeightMm =
      override?.heightMm ?? (text.height != null ? text.height * pageHeight : null);
    const fontSizeMm = effectiveFontSizeMm(
      typography,
      text.content,
      widthMm,
      storedHeightMm ?? pageHeight * 0.1,
    );
    const segments = parseRichText(text.content);
    const inlineScale = inlineFontScale(typography, fontSizeMm);
    const lines = wrapRichText(segments, {
      widthMm,
      fontSizeMm,
      lineHeight: typography.lineHeight,
      sizeScale: inlineScale,
    });
    const contentHeightMm = Math.max(
      fontSizeMm,
      lines.reduce((total, line) => total + line.heightMm, 0),
    );
    return {
      typography,
      widthMm,
      heightMm: storedHeightMm ?? contentHeightMm,
      fontSizeMm,
      inlineScale,
      lines,
    };
  }

  function textBoxMm(text: TextDetail): BoxMm {
    const layout = textLayout(text);
    return {
      x: (text.positionX ?? 0) * pageWidth,
      y: (text.positionY ?? 0) * pageHeight,
      width: layout.widthMm,
      height: layout.heightMm,
    };
  }

  function snapTargets(
    excludedFrameId?: string,
    excludedTextId?: string,
  ): {
    x: number[];
    y: number[];
  } {
    const x = [0, pageWidth / 2, pageWidth];
    const y = [0, pageHeight / 2, pageHeight];
    if (safeMarginMm > 0) {
      x.push(safeMarginMm, pageWidth - safeMarginMm);
      y.push(safeMarginMm, pageHeight - safeMarginMm);
    }
    for (const frame of page.frames) {
      if (frame.id === excludedFrameId) continue;
      x.push(
        frame.x * pageWidth,
        (frame.x + frame.width / 2) * pageWidth,
        (frame.x + frame.width) * pageWidth,
      );
      y.push(
        frame.y * pageHeight,
        (frame.y + frame.height / 2) * pageHeight,
        (frame.y + frame.height) * pageHeight,
      );
    }
    for (const text of page.texts ?? []) {
      if (text.id === excludedTextId) continue;
      const box = textBoxMm(text);
      x.push(box.x, box.x + box.width / 2, box.x + box.width);
      y.push(box.y, box.y + box.height / 2, box.y + box.height);
    }
    return { x, y };
  }

  function pointerMm(event: { clientX: number; clientY: number }): { x: number; y: number } | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function beginDrag(
    event: React.PointerEvent<Element>,
    frame: FrameDetail,
    mode: 'move' | 'resize',
  ) {
    if (frame.locked) return;
    event.preventDefault();
    event.stopPropagation();
    const point = pointerMm(event);
    if (!point) return;
    svgRef.current?.setPointerCapture(event.pointerId);
    onSelectFrame(frame.id, event.shiftKey || event.metaKey);
    onSelectText(null);
    setTextDrag(null);
    if (event.shiftKey || event.metaKey) return;
    setDrag({
      frameId: frame.id,
      mode,
      pointerStart: point,
      startRect: frameRect(frame),
      currentRect: frameRect(frame),
      guides: [],
    });
  }

  function beginTextDrag(
    event: React.PointerEvent<Element>,
    text: TextDetail,
    mode: 'move' | 'resize-x' | 'resize-y' | 'resize' = 'move',
  ) {
    event.preventDefault();
    event.stopPropagation();
    const point = pointerMm(event);
    if (!point) return;
    const box = textBoxMm(text);
    svgRef.current?.setPointerCapture(event.pointerId);
    onSelectText(text.id);
    onSelectFrame(null);
    setDrag(null);
    setTextDrag({
      textId: text.id,
      mode,
      pointerStart: point,
      startX: text.positionX ?? 0,
      startY: text.positionY ?? 0,
      startWidth: text.width ?? 1,
      startHeight: text.height ?? box.height / pageHeight,
      currentX: text.positionX ?? 0,
      currentY: text.positionY ?? 0,
      widthMm: box.width,
      heightMm: box.height,
      guides: [],
    });
  }

  function beginMarquee(event: React.PointerEvent<Element>) {
    event.preventDefault();
    event.stopPropagation();
    const point = pointerMm(event);
    if (!point) return;
    svgRef.current?.setPointerCapture(event.pointerId);
    onSelectText(null);
    setDrag(null);
    setTextDrag(null);
    setMarquee({
      start: point,
      current: point,
      additive: event.shiftKey || event.metaKey,
    });
  }

  function handlePointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (marquee) {
      const point = pointerMm(event);
      if (!point) return;
      setMarquee({ ...marquee, current: point });
      return;
    }
    if (textDrag) {
      const point = pointerMm(event);
      if (!point) return;
      const dx = (point.x - textDrag.pointerStart.x) / pageWidth;
      const dy = (point.y - textDrag.pointerStart.y) / pageHeight;
      if (textDrag.mode !== 'move') {
        const minTextWidth = Math.min(1, 10 / pageWidth);
        const minTextHeight = Math.min(1, 10 / pageHeight);
        const targets = snapTargets(undefined, textDrag.textId);
        let width =
          textDrag.mode === 'resize-y'
            ? textDrag.startWidth
            : Math.min(
                Math.max(textDrag.startWidth + dx, minTextWidth),
                Math.max(minTextWidth, 1 - textDrag.startX),
              );
        let height =
          textDrag.mode === 'resize-x'
            ? textDrag.startHeight
            : Math.min(
                Math.max(textDrag.startHeight + dy, minTextHeight),
                Math.max(minTextHeight, 1 - textDrag.startY),
              );
        const guides: SnapGuide[] = [];
        if (textDrag.mode !== 'resize-y') {
          const snapped = snapEdge(
            (textDrag.startX + width) * pageWidth,
            targets.x,
            snapThresholdMm,
            'x',
          );
          width = Math.min(
            Math.max(snapped.value / pageWidth - textDrag.startX, minTextWidth),
            Math.max(minTextWidth, 1 - textDrag.startX),
          );
          if (snapped.guide) guides.push(snapped.guide);
        }
        if (textDrag.mode !== 'resize-x') {
          const snapped = snapEdge(
            (textDrag.startY + height) * pageHeight,
            targets.y,
            snapThresholdMm,
            'y',
          );
          height = Math.min(
            Math.max(snapped.value / pageHeight - textDrag.startY, minTextHeight),
            Math.max(minTextHeight, 1 - textDrag.startY),
          );
          if (snapped.guide) guides.push(snapped.guide);
        }
        setTextDrag({
          ...textDrag,
          currentX: textDrag.startX,
          currentY: textDrag.startY,
          widthMm: width * pageWidth,
          heightMm: height * pageHeight,
          guides,
        });
        return;
      }
      const maxX = Math.max(0, 1 - textDrag.widthMm / pageWidth);
      const maxY = Math.max(0, 1 - textDrag.heightMm / pageHeight);
      const desiredX = Math.min(Math.max(textDrag.startX + dx, 0), maxX);
      const desiredY = Math.min(Math.max(textDrag.startY + dy, 0), maxY);
      const snapped = snapBoxToTargets(
        {
          x: desiredX * pageWidth,
          y: desiredY * pageHeight,
          width: textDrag.widthMm,
          height: textDrag.heightMm,
        },
        snapTargets(undefined, textDrag.textId),
        snapThresholdMm,
      );
      setTextDrag({
        ...textDrag,
        currentX: Math.min(Math.max(snapped.x / pageWidth, 0), maxX),
        currentY: Math.min(Math.max(snapped.y / pageHeight, 0), maxY),
        guides: snapped.guides,
      });
      return;
    }
    if (!drag) return;
    const point = pointerMm(event);
    if (!point) return;
    const deltaX = (point.x - drag.pointerStart.x) / pageWidth;
    const deltaY = (point.y - drag.pointerStart.y) / pageHeight;
    let currentRect =
      drag.mode === 'move'
        ? moveRect(drag.startRect, deltaX, deltaY)
        : resizeRect(drag.startRect, deltaX, deltaY, minWidth, minHeight);
    let guides: SnapGuide[] = [];
    if (drag.mode === 'move') {
      const snapped = snapBoxToTargets(
        {
          x: currentRect.x * pageWidth,
          y: currentRect.y * pageHeight,
          width: currentRect.width * pageWidth,
          height: currentRect.height * pageHeight,
        },
        snapTargets(drag.frameId),
        snapThresholdMm,
      );
      currentRect = {
        ...currentRect,
        x: Math.min(Math.max(snapped.x / pageWidth, 0), Math.max(0, 1 - currentRect.width)),
        y: Math.min(Math.max(snapped.y / pageHeight, 0), Math.max(0, 1 - currentRect.height)),
      };
      guides = snapped.guides;
    }
    setDrag({ ...drag, currentRect, guides });
  }

  function endDrag(event: React.PointerEvent<SVGSVGElement>) {
    if (marquee) {
      if (svgRef.current?.hasPointerCapture(event.pointerId)) {
        svgRef.current.releasePointerCapture(event.pointerId);
      }
      const minX = Math.max(0, Math.min(marquee.start.x, marquee.current.x));
      const minY = Math.max(0, Math.min(marquee.start.y, marquee.current.y));
      const maxX = Math.min(pageWidth, Math.max(marquee.start.x, marquee.current.x));
      const maxY = Math.min(pageHeight, Math.max(marquee.start.y, marquee.current.y));
      const width = Math.max(0, maxX - minX);
      const height = Math.max(0, maxY - minY);
      const clickThreshold = Math.max(2, Math.min(pageWidth, pageHeight) * 0.005);
      if (width < clickThreshold && height < clickThreshold) {
        if (!marquee.additive) onMarqueeSelect([], false);
      } else {
        const rect = {
          x: minX / pageWidth,
          y: minY / pageHeight,
          width: width / pageWidth,
          height: height / pageHeight,
        };
        const ids = page.frames
          .filter((frame) => !frame.locked && rectsIntersect(frameRect(frame), rect))
          .map((frame) => frame.id);
        onMarqueeSelect(ids, marquee.additive);
      }
      setMarquee(null);
      return;
    }
    if (textDrag) {
      if (svgRef.current?.hasPointerCapture(event.pointerId)) {
        svgRef.current.releasePointerCapture(event.pointerId);
      }
      if (textDrag.mode !== 'move') {
        onCommitText(textDrag.textId, {
          width: textDrag.widthMm / pageWidth,
          height: textDrag.heightMm / pageHeight,
        });
      } else {
        onCommitText(textDrag.textId, {
          positionX: textDrag.currentX,
          positionY: textDrag.currentY,
        });
      }
      setTextDrag(null);
      return;
    }
    if (!drag) return;
    if (svgRef.current?.hasPointerCapture(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }
    onCommitFrame(drag.frameId, drag.currentRect);
    setDrag(null);
  }

  const frames = [...page.frames].toSorted(
    (left, right) => (left.zIndex ?? 0) - (right.zIndex ?? 0) || left.position - right.position,
  );

  return (
    <svg
      ref={svgRef}
      viewBox={`${-bleedMm} ${-bleedMm} ${pageWidth + bleedMm * 2} ${pageHeight + bleedMm * 2}`}
      role="application"
      aria-label={t('designer.canvas.label', {
        page: page.position + 1,
        width: Math.round(pageWidth),
        height: Math.round(pageHeight),
      })}
      style={{ width: '100%', height: '100%', touchAction: 'none', userSelect: 'none' }}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <rect
        x={-bleedMm}
        y={-bleedMm}
        width={pageWidth + bleedMm * 2}
        height={pageHeight + bleedMm * 2}
        fill="var(--color-background-muted)"
        onPointerDown={beginMarquee}
      />

      <rect
        x={0}
        y={0}
        width={pageWidth}
        height={pageHeight}
        fill="var(--color-background-card)"
        stroke="var(--color-border)"
        strokeWidth={strokeWidth}
        vectorEffect="non-scaling-stroke"
        onPointerDown={beginMarquee}
      />

      {safeMarginMm > 0 && (
        <rect
          x={safeMarginMm}
          y={safeMarginMm}
          width={Math.max(0, pageWidth - safeMarginMm * 2)}
          height={Math.max(0, pageHeight - safeMarginMm * 2)}
          fill="none"
          stroke="var(--color-border-emphasized)"
          strokeWidth={strokeWidth}
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}

      {frames.length === 0 && (
        <text
          x={pageWidth / 2}
          y={pageHeight / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="var(--color-icon-secondary)"
          fontSize={pageWidth * 0.035}
        >
          {t('designer.canvas.emptyPage')}
        </text>
      )}

      {frames.map((frame) => {
        const rect = drag && drag.frameId === frame.id ? drag.currentRect : frameRect(frame);
        const xMm = rect.x * pageWidth;
        const yMm = rect.y * pageHeight;
        const widthMm = rect.width * pageWidth;
        const heightMm = rect.height * pageHeight;
        const padding = Math.max(0, frame.paddingMm ?? 0);
        const photoX = xMm + padding;
        const photoY = yMm + padding;
        const photoWidth = Math.max(0.1, widthMm - padding * 2);
        const photoHeight = Math.max(0.1, heightMm - padding * 2);
        const clipId = `frame-clip-${page.id}-${frame.id}`;
        const recipe = readFrameRecipe(frame.recipe);
        const assetAspect = frame.assetId ? assetAspects.get(frame.assetId) : undefined;
        const hasRecipe =
          recipe !== null &&
          frame.assetId !== null &&
          assetAspect !== undefined &&
          !isNeutralRecipe(recipe);
        const isSelected = selectedFrameIds.includes(frame.id);
        const isSelectedPrimary = selectedFrameId === frame.id;
        const isDragging = drag?.frameId === frame.id;

        return (
          <g key={frame.id}>
            <defs>
              <clipPath id={clipId}>
                <rect x={photoX} y={photoY} width={photoWidth} height={photoHeight} />
              </clipPath>
            </defs>

            {frame.assetId && hasRecipe && recipe ? (
              (() => {
                const sourceWidth = 1;
                const sourceHeight = 1 / (assetAspect as number);
                const transformed = recipeDimensions(sourceWidth, sourceHeight, recipe.rotation);
                const crop = recipe.crop;
                return (
                  <svg
                    x={photoX}
                    y={photoY}
                    width={photoWidth}
                    height={photoHeight}
                    viewBox={`${crop.x * transformed.width} ${crop.y * transformed.height} ${
                      crop.width * transformed.width
                    } ${crop.height * transformed.height}`}
                    preserveAspectRatio={
                      frame.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'
                    }
                    overflow="hidden"
                    pointerEvents="none"
                  >
                    <g transform={recipeImageTransform(recipe, sourceWidth, sourceHeight)}>
                      <image
                        href={previewUrl(frame.assetId)}
                        width={sourceWidth}
                        height={sourceHeight}
                        preserveAspectRatio="none"
                        style={{ filter: cssFilterForLook(recipe.look) }}
                      />
                    </g>
                  </svg>
                );
              })()
            ) : frame.assetId ? (
              <image
                href={previewUrl(frame.assetId)}
                x={photoX}
                y={photoY}
                width={photoWidth}
                height={photoHeight}
                preserveAspectRatio={frame.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}
                clipPath={`url(#${clipId})`}
                pointerEvents="none"
              />
            ) : (
              <rect
                x={xMm}
                y={yMm}
                width={widthMm}
                height={heightMm}
                fill="transparent"
                stroke="var(--color-border)"
                strokeWidth={strokeWidth}
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            )}

            <rect
              x={xMm}
              y={yMm}
              width={widthMm}
              height={heightMm}
              fill="transparent"
              stroke={isSelected ? 'var(--color-accent)' : 'var(--color-border-emphasized)'}
              strokeWidth={isSelected ? 2 : strokeWidth}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />

            <foreignObject x={xMm} y={yMm} width={widthMm} height={heightMm}>
              <button
                type="button"
                aria-label={t('designer.canvas.frame', {
                  index: frame.position + 1,
                  width: Math.round(widthMm),
                  height: Math.round(heightMm),
                })}
                style={{
                  width: '100%',
                  height: '100%',
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  cursor: frame.locked ? 'not-allowed' : isDragging ? 'grabbing' : 'grab',
                }}
                onPointerDown={(event) => beginDrag(event, frame, 'move')}
                onClick={(event) => {
                  if (event.detail === 0) onSelectFrame(frame.id);
                }}
              />
            </foreignObject>

            {isSelectedPrimary && !frame.locked && (
              <rect
                x={xMm + widthMm - handleSize}
                y={yMm + heightMm - handleSize}
                width={handleSize}
                height={handleSize}
                fill="var(--color-accent)"
                stroke="var(--color-background-card)"
                strokeWidth={strokeWidth}
                vectorEffect="non-scaling-stroke"
                style={{ cursor: 'nwse-resize' }}
                onPointerDown={(event) => beginDrag(event, frame, 'resize')}
              />
            )}

            {frame.locked && (
              <text
                x={xMm + widthMm / 2}
                y={yMm + Math.min(heightMm / 2, pageHeight * 0.05)}
                textAnchor="middle"
                fill="var(--color-icon-secondary)"
                fontSize={pageWidth * 0.025}
                pointerEvents="none"
              >
                {t('designer.canvas.locked')}
              </text>
            )}
          </g>
        );
      })}

      {marquee &&
        (() => {
          const x = Math.min(marquee.start.x, marquee.current.x);
          const y = Math.min(marquee.start.y, marquee.current.y);
          const width = Math.abs(marquee.current.x - marquee.start.x);
          const height = Math.abs(marquee.current.y - marquee.start.y);
          return (
            <rect
              x={x}
              y={y}
              width={width}
              height={height}
              fill="var(--color-accent-muted)"
              stroke="var(--color-accent)"
              strokeWidth={strokeWidth}
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          );
        })()}

      {(textDrag?.guides ?? drag?.guides ?? []).map((guide) => (
        <line
          key={`snap-${guide.axis}-${guide.positionMm}`}
          x1={guide.axis === 'x' ? guide.positionMm : -bleedMm}
          y1={guide.axis === 'y' ? guide.positionMm : -bleedMm}
          x2={guide.axis === 'x' ? guide.positionMm : pageWidth + bleedMm}
          y2={guide.axis === 'y' ? guide.positionMm : pageHeight + bleedMm}
          stroke="var(--color-accent)"
          strokeWidth={strokeWidth}
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      ))}

      {sortTextsByZ(page.texts ?? []).map((text) => {
        const isDragging = textDrag?.textId === text.id;
        const layout = textLayout(
          text,
          isDragging ? { widthMm: textDrag?.widthMm, heightMm: textDrag?.heightMm } : undefined,
        );
        const isSelected = selectedTextId === text.id;
        const boxWidth = layout.widthMm;
        const boxHeight = layout.heightMm;
        const positionX = isDragging ? (textDrag?.currentX ?? 0) : (text.positionX ?? 0);
        const positionY = isDragging ? (textDrag?.currentY ?? 0) : (text.positionY ?? 0);
        const boxX = positionX * pageWidth;
        const boxY = positionY * pageHeight;
        const alignment = text.alignment ?? 'left';
        const lineX = (widthMm: number): number =>
          alignment === 'left'
            ? boxX
            : alignment === 'right'
              ? boxX + boxWidth - widthMm
              : boxX + (boxWidth - widthMm) / 2;

        return (
          <g key={text.id}>
            {isSelected && (
              <>
                <rect
                  x={boxX}
                  y={boxY}
                  width={boxWidth}
                  height={boxHeight}
                  fill="none"
                  stroke="var(--color-accent)"
                  strokeWidth={strokeWidth}
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
                <rect
                  x={boxX}
                  y={boxY}
                  width={handleSize}
                  height={handleSize}
                  fill="var(--color-accent)"
                  stroke="var(--color-background-card)"
                  strokeWidth={strokeWidth}
                  vectorEffect="non-scaling-stroke"
                  style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
                  onPointerDown={(event) => beginTextDrag(event, text)}
                />
                <rect
                  x={boxX + boxWidth - handleSize / 2}
                  y={boxY + boxHeight / 2 - handleSize / 2}
                  width={handleSize}
                  height={handleSize}
                  fill="var(--color-accent)"
                  stroke="var(--color-background-card)"
                  strokeWidth={strokeWidth}
                  vectorEffect="non-scaling-stroke"
                  style={{ cursor: 'ew-resize' }}
                  onPointerDown={(event) => beginTextDrag(event, text, 'resize-x')}
                />
                <rect
                  x={boxX + boxWidth / 2 - handleSize / 2}
                  y={boxY + boxHeight - handleSize / 2}
                  width={handleSize}
                  height={handleSize}
                  fill="var(--color-accent)"
                  stroke="var(--color-background-card)"
                  strokeWidth={strokeWidth}
                  vectorEffect="non-scaling-stroke"
                  style={{ cursor: 'ns-resize' }}
                  onPointerDown={(event) => beginTextDrag(event, text, 'resize-y')}
                />
                <rect
                  x={boxX + boxWidth - handleSize / 2}
                  y={boxY + boxHeight - handleSize / 2}
                  width={handleSize}
                  height={handleSize}
                  fill="var(--color-accent)"
                  stroke="var(--color-background-card)"
                  strokeWidth={strokeWidth}
                  vectorEffect="non-scaling-stroke"
                  style={{ cursor: 'nwse-resize' }}
                  onPointerDown={(event) => beginTextDrag(event, text, 'resize')}
                />
              </>
            )}
            <defs>
              <clipPath id={`text-clip-${page.id}-${text.id}`}>
                <rect x={boxX} y={boxY} width={boxWidth} height={boxHeight} />
              </clipPath>
            </defs>
            <text
              x={boxX}
              y={boxY}
              fill={layout.typography.color}
              fontFamily={layout.typography.fontFamily}
              fontSize={layout.fontSizeMm}
              fontWeight={layout.typography.bold ? 'bold' : undefined}
              fontStyle={layout.typography.italic ? 'italic' : undefined}
              dominantBaseline="hanging"
              xmlSpace="preserve"
              clipPath={`url(#text-clip-${page.id}-${text.id})`}
              pointerEvents="auto"
              style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
              onPointerDown={(event) => beginTextDrag(event, text)}
              onClick={() => onSelectText(text.id)}
            >
              {layout.lines.map((line, lineIndex) => {
                const lineY =
                  boxY +
                  layout.lines
                    .slice(0, lineIndex)
                    .reduce((total, previous) => total + previous.heightMm, 0);
                return line.segments.map((segment, segmentIndex) => (
                  <tspan
                    key={`${lineIndex}-${segmentIndex}`}
                    x={segmentIndex === 0 ? lineX(line.widthMm) : undefined}
                    y={lineY}
                    fill={segment.color ?? layout.typography.color}
                    fontFamily={segment.fontFamily ?? layout.typography.fontFamily}
                    textDecoration={segment.underline ? 'underline' : undefined}
                    fontSize={
                      segment.fontSizeMm !== null
                        ? segment.fontSizeMm * layout.inlineScale
                        : layout.fontSizeMm
                    }
                    fontWeight={segment.bold || layout.typography.bold ? 'bold' : undefined}
                    fontStyle={segment.italic || layout.typography.italic ? 'italic' : undefined}
                  >
                    {segment.text}
                  </tspan>
                ));
              })}
            </text>
          </g>
        );
      })}

      {showPrintMarks && bleedMm > 0 && (
        <g pointerEvents="none">
          {(() => {
            const gap = bleedMm * 0.2;
            const length = Math.min(bleedMm * 0.7, 5);
            const positions = [
              [0, 0, -1, -1],
              [pageWidth, 0, 1, -1],
              [0, pageHeight, -1, 1],
              [pageWidth, pageHeight, 1, 1],
            ] as const;
            return positions.map(([x, y, dx, dy], index) => (
              <g
                key={`crop-${index}`}
                stroke="var(--color-accent)"
                strokeWidth={strokeWidth}
                vectorEffect="non-scaling-stroke"
              >
                <line x1={x + dx * gap} y1={y} x2={x + dx * (gap + length)} y2={y} />
                <line x1={x} y1={y + dy * gap} x2={x} y2={y + dy * (gap + length)} />
              </g>
            ));
          })()}
          {(
            [
              [-bleedMm / 2, -bleedMm / 2],
              [pageWidth + bleedMm / 2, -bleedMm / 2],
              [-bleedMm / 2, pageHeight + bleedMm / 2],
              [pageWidth + bleedMm / 2, pageHeight + bleedMm / 2],
            ] as Array<[number, number]>
          ).map(([x, y], index) => (
            <g
              key={`register-${index}`}
              stroke="var(--color-accent)"
              fill="none"
              strokeWidth={strokeWidth}
              vectorEffect="non-scaling-stroke"
            >
              <circle cx={x} cy={y} r={bleedMm * 0.22} />
              <line x1={x - bleedMm * 0.35} y1={y} x2={x + bleedMm * 0.35} y2={y} />
              <line x1={x} y1={y - bleedMm * 0.35} x2={x} y2={y + bleedMm * 0.35} />
            </g>
          ))}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
            <rect
              key={`bar-${index}`}
              x={pageWidth / 2 - pageWidth * 0.2 + (pageWidth * 0.4 * index) / 8}
              y={pageHeight + bleedMm * 0.3}
              width={(pageWidth * 0.4) / 8}
              height={bleedMm * 0.4}
              fill={
                index % 2 === 0
                  ? 'var(--color-accent)'
                  : index % 3 === 0
                    ? 'var(--color-border-emphasized)'
                    : 'var(--color-icon-secondary)'
              }
            />
          ))}
          <text
            x={0}
            y={pageHeight + bleedMm * 0.75}
            fontSize={Math.max(1.5, bleedMm * 0.3)}
            fill="var(--color-icon-secondary)"
            fontFamily="Helvetica, Arial, sans-serif"
          >
            {albumName} · p{page.position + 1}
          </text>
        </g>
      )}
    </svg>
  );
}
