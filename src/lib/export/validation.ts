import type { ExportIssue, PageExportMetrics, PageValidationResult } from './types';

export interface FrameValidationInput {
  id: string;
  position: number;
  assetId: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  photoWidthMm: number | null;
  photoHeightMm: number | null;
  assetWidthPx: number | null;
  assetHeightPx: number | null;
}

export interface PageValidationInput {
  pageId: string;
  position: number;
  pageWidthMm: number;
  pageHeightMm: number;
  safeMarginMm: number;
  frames: readonly FrameValidationInput[];
  textCount: number;
}

const MM_PER_INCH = 25.4;
const OVERLAP_EPSILON = 1e-6;
const MIN_DPI_ERROR = 120;
const MIN_DPI_WARNING = 200;

function overlaps(left: FrameValidationInput, right: FrameValidationInput): boolean {
  const x = Math.max(
    0,
    Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x),
  );
  const y = Math.max(
    0,
    Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y),
  );
  return x * y > OVERLAP_EPSILON;
}

function effectiveDpi(
  frame: FrameValidationInput,
  pageWidthMm: number,
  pageHeightMm: number,
): number | null {
  if (!frame.assetWidthPx || !frame.assetHeightPx) {
    return null;
  }
  const widthMm = frame.photoWidthMm ?? frame.width * pageWidthMm;
  const heightMm = frame.photoHeightMm ?? frame.height * pageHeightMm;
  if (widthMm <= 0 || heightMm <= 0) {
    return null;
  }
  return Math.min(
    frame.assetWidthPx / (widthMm / MM_PER_INCH),
    frame.assetHeightPx / (heightMm / MM_PER_INCH),
  );
}

/** Deterministic, asset-agnostic validation for one page. */
export function validatePage(input: PageValidationInput): PageValidationResult {
  const issues: ExportIssue[] = [];
  const { pageWidthMm, pageHeightMm, safeMarginMm } = input;
  let photoCount = 0;
  let minEffectiveDpi: number | null = null;
  let overlapCount = 0;

  if (input.frames.length === 0) {
    issues.push({
      code: 'empty_page',
      severity: 'warning',
      message: 'The page has no photo frames.',
    });
  }

  for (const frame of input.frames) {
    if (!frame.assetId) {
      issues.push({
        code: 'empty_frame',
        severity: 'warning',
        message: 'The frame has no photograph.',
        frameId: frame.id,
      });
      continue;
    }
    photoCount += 1;
    if (frame.assetWidthPx === null || frame.assetHeightPx === null) {
      issues.push({
        code: 'missing_asset',
        severity: 'error',
        message: 'The placed photograph could not be read.',
        frameId: frame.id,
      });
      continue;
    }

    if (
      frame.x < 0 ||
      frame.y < 0 ||
      frame.x + frame.width > 1 + OVERLAP_EPSILON ||
      frame.y + frame.height > 1 + OVERLAP_EPSILON
    ) {
      issues.push({
        code: 'frame_outside_page',
        severity: 'error',
        message: 'The frame extends outside the trim area.',
        frameId: frame.id,
      });
    }

    const safeX = safeMarginMm / pageWidthMm;
    const safeY = safeMarginMm / pageHeightMm;
    const tolerance = 1e-6;
    if (
      frame.x < safeX - tolerance ||
      frame.y < safeY - tolerance ||
      frame.x + frame.width > 1 - safeX + tolerance ||
      frame.y + frame.height > 1 - safeY + tolerance
    ) {
      issues.push({
        code: 'outside_safe_area',
        severity: 'warning',
        message: 'The frame extends into the safe margin.',
        frameId: frame.id,
      });
    }

    const dpi = effectiveDpi(frame, pageWidthMm, pageHeightMm);
    if (dpi !== null) {
      minEffectiveDpi = minEffectiveDpi === null ? dpi : Math.min(minEffectiveDpi, dpi);
      if (dpi < MIN_DPI_ERROR) {
        issues.push({
          code: 'low_effective_dpi',
          severity: 'error',
          message: 'The photograph is below 120 effective DPI at this print size.',
          frameId: frame.id,
          details: { effectiveDpi: Math.round(dpi) },
        });
      } else if (dpi < MIN_DPI_WARNING) {
        issues.push({
          code: 'low_effective_dpi',
          severity: 'warning',
          message: 'The photograph is below 200 effective DPI at this print size.',
          frameId: frame.id,
          details: { effectiveDpi: Math.round(dpi) },
        });
      }
    }
  }

  for (let i = 0; i < input.frames.length; i += 1) {
    for (let j = i + 1; j < input.frames.length; j += 1) {
      const left = input.frames[i];
      const right = input.frames[j];
      if (left && right && overlaps(left, right)) {
        overlapCount += 1;
        issues.push({
          code: 'frame_overlap',
          severity: 'warning',
          message: 'Two frames overlap.',
          details: { first: left.id, second: right.id },
        });
      }
    }
  }

  const metrics: PageExportMetrics = {
    frameCount: input.frames.length,
    photoCount,
    minEffectiveDpi: minEffectiveDpi === null ? null : Math.round(minEffectiveDpi),
    overlapCount,
  };

  return {
    pageId: input.pageId,
    position: input.position,
    issues,
    metrics,
  };
}

export function summarizePages(pages: readonly PageValidationResult[]): {
  errors: number;
  warnings: number;
  pages: number;
} {
  let errors = 0;
  let warnings = 0;
  for (const page of pages) {
    for (const issue of page.issues) {
      if (issue.severity === 'error') errors += 1;
      else warnings += 1;
    }
  }
  return { errors, warnings, pages: pages.length };
}
