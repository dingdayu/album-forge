'use client';

import { useRef, useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { cssFilterForLook } from '@/lib/edit/preview';
import type { AlbumPageDetail, FrameDetail } from '@/lib/albums/types';

import {
  MIN_FRAME_MM,
  frameRect,
  moveRect,
  recipeDimensions,
  recipeImageTransform,
  resizeRect,
  type NormalizedRect,
} from './geometry';
import { isNeutralRecipe, readFrameRecipe } from './recipe-utils';

interface DragState {
  frameId: string;
  mode: 'move' | 'resize';
  pointerStart: { x: number; y: number };
  startRect: NormalizedRect;
  currentRect: NormalizedRect;
}

export interface PageCanvasProps {
  page: AlbumPageDetail;
  bleedMm: number;
  safeMarginMm: number;
  selectedFrameId: string | null;
  assetAspects: ReadonlyMap<string, number>;
  onSelectFrame: (frameId: string | null) => void;
  onCommitFrame: (frameId: string, rect: NormalizedRect) => void;
}

interface CanvasTypography {
  fontSizeMm: number;
  color: string;
  fontFamily: string;
  lineHeight: number;
}

const DEFAULT_CANVAS_TYPOGRAPHY: CanvasTypography = {
  fontSizeMm: 3.2,
  color: '#5b4a3a',
  fontFamily: 'Helvetica, Arial, sans-serif',
  lineHeight: 1.2,
};

function readCanvasTypography(value: unknown): CanvasTypography {
  if (typeof value !== 'object' || value === null) return DEFAULT_CANVAS_TYPOGRAPHY;
  const record = value as Record<string, unknown>;
  return {
    fontSizeMm:
      typeof record.fontSizeMm === 'number' && record.fontSizeMm > 0
        ? record.fontSizeMm
        : DEFAULT_CANVAS_TYPOGRAPHY.fontSizeMm,
    color: typeof record.color === 'string' ? record.color : DEFAULT_CANVAS_TYPOGRAPHY.color,
    fontFamily:
      typeof record.fontFamily === 'string'
        ? record.fontFamily
        : DEFAULT_CANVAS_TYPOGRAPHY.fontFamily,
    lineHeight:
      typeof record.lineHeight === 'number' && record.lineHeight > 0
        ? record.lineHeight
        : DEFAULT_CANVAS_TYPOGRAPHY.lineHeight,
  };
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
  assetAspects,
  onSelectFrame,
  onCommitFrame,
}: PageCanvasProps) {
  const { t } = useI18n();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const pageWidth = page.pageWidthMm;
  const pageHeight = page.pageHeightMm;
  const minWidth = MIN_FRAME_MM / pageWidth;
  const minHeight = MIN_FRAME_MM / pageHeight;
  const handleSize = Math.max(3, pageWidth * 0.008);
  const strokeWidth = 1;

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
    onSelectFrame(frame.id);
    setDrag({
      frameId: frame.id,
      mode,
      pointerStart: point,
      startRect: frameRect(frame),
      currentRect: frameRect(frame),
    });
  }

  function handlePointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const point = pointerMm(event);
    if (!point) return;
    const deltaX = (point.x - drag.pointerStart.x) / pageWidth;
    const deltaY = (point.y - drag.pointerStart.y) / pageHeight;
    const currentRect =
      drag.mode === 'move'
        ? moveRect(drag.startRect, deltaX, deltaY)
        : resizeRect(drag.startRect, deltaX, deltaY, minWidth, minHeight);
    setDrag({ ...drag, currentRect });
  }

  function endDrag(event: React.PointerEvent<SVGSVGElement>) {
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
        onPointerDown={() => onSelectFrame(null)}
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
        onPointerDown={() => onSelectFrame(null)}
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
        const isSelected = selectedFrameId === frame.id;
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
                    preserveAspectRatio="xMidYMid slice"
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
                preserveAspectRatio="xMidYMid slice"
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
                onFocus={() => onSelectFrame(frame.id)}
                onClick={() => onSelectFrame(frame.id)}
              />
            </foreignObject>

            {isSelected && !frame.locked && (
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

      {(page.texts ?? []).map((text) => {
        const typography = readCanvasTypography(text.typography);
        const boxX = (text.positionX ?? 0) * pageWidth;
        const boxY = (text.positionY ?? 0) * pageHeight;
        const boxWidth = (text.width ?? 1) * pageWidth;
        const alignment = text.alignment ?? 'left';
        const anchor = alignment === 'left' ? 'start' : alignment === 'right' ? 'end' : 'middle';
        const textX =
          alignment === 'left'
            ? boxX
            : alignment === 'right'
              ? boxX + boxWidth
              : boxX + boxWidth / 2;
        const lineHeightMm = typography.fontSizeMm * typography.lineHeight;
        const lines = text.content.split('\n');
        return (
          <text
            key={text.id}
            x={textX}
            y={boxY}
            fill={typography.color}
            fontFamily={typography.fontFamily}
            fontSize={typography.fontSizeMm}
            textAnchor={anchor}
            dominantBaseline="hanging"
            xmlSpace="preserve"
            pointerEvents="none"
          >
            {lines.map((line, index) => (
              <tspan key={index} x={textX} dy={index === 0 ? 0 : lineHeightMm}>
                {line}
              </tspan>
            ))}
          </text>
        );
      })}
    </svg>
  );
}
