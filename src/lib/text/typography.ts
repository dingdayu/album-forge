/**
 * Shared text typography contract for the designer, JPEG proof and PDF.
 *
 * Styling is stored in the `text_elements.typography` JSON document, so these
 * extra flags do not need a database migration:
 * - `bold` / `italic`: whole-box emphasis
 * - `autoFit`: derive the font size from the text box width/height
 * - `zIndex`: order text boxes relative to each other
 */

import type { TextDetail } from '@/lib/albums/types';

import { fitRichTextFontSize } from './rich-text';

export interface TextTypography {
  fontSizeMm: number;
  color: string;
  fontFamily: string;
  lineHeight: number;
  bold: boolean;
  italic: boolean;
  autoFit: boolean;
  zIndex: number;
}

/** CSS font stacks shared with the canvas and print renderer. */
export const TEXT_FONT_STACKS = {
  maShanZheng: 'Ma Shan Zheng, LXGW WenKai, Kaiti SC, serif',
  smileySans: 'Smiley Sans, Smiley Sans Oblique, Helvetica Neue, sans-serif',
  lxgw: 'LXGW WenKai, Kaiti SC, serif',
  sans: 'Helvetica, Arial, sans-serif',
  serif: 'Songti SC, SimSun, serif',
} as const;

export const FALLBACK_TEXT_TYPOGRAPHY: TextTypography = {
  fontSizeMm: 3.2,
  color: '#5b4a3a',
  fontFamily: TEXT_FONT_STACKS.sans,
  lineHeight: 1.2,
  bold: false,
  italic: false,
  autoFit: false,
  zIndex: 0,
};

/** Typography used for newly added text elements. */
export const DEFAULT_TEXT_TYPOGRAPHY: TextTypography = {
  fontSizeMm: 5,
  color: '#3f2f22',
  fontFamily: TEXT_FONT_STACKS.maShanZheng,
  lineHeight: 1.2,
  bold: false,
  italic: false,
  autoFit: false,
  zIndex: 0,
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
    bold: record.bold === true,
    italic: record.italic === true,
    autoFit: record.autoFit === true,
    zIndex: typeof record.zIndex === 'number' && Number.isFinite(record.zIndex) ? record.zIndex : 0,
  };
}

export function hasTextEmphasis(typography: TextTypography): boolean {
  return typography.bold || typography.italic;
}

/** Stable z-order sort; equal z-indexes keep the database/array order. */
export function sortTextsByZ(texts: readonly TextDetail[]): TextDetail[] {
  return texts.toSorted(
    (left, right) =>
      readTextTypography(left.typography).zIndex - readTextTypography(right.typography).zIndex,
  );
}

/**
 * Resolve the font size used for layout. With `autoFit`, the stored size is a
 * fallback; the box dimensions decide the actual size.
 */
export function inlineFontScale(typography: TextTypography, effectiveSizeMm: number): number {
  if (!typography.autoFit || typography.fontSizeMm <= 0) return 1;
  return effectiveSizeMm / typography.fontSizeMm;
}

export function effectiveFontSizeMm(
  typography: TextTypography,
  content: string,
  widthMm: number,
  heightMm: number,
): number {
  if (!typography.autoFit) return typography.fontSizeMm;
  return fitRichTextFontSize(content, {
    widthMm,
    heightMm,
    lineHeight: typography.lineHeight,
    minFontSizeMm: 1,
    maxFontSizeMm: 50,
    authoredBaseFontSizeMm: typography.fontSizeMm,
    scaleInlineSizes: true,
  });
}
