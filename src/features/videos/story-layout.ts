import type { FrameInput, TextInput } from '@/lib/albums/types';

export type StoryLayout = 'two' | 'four' | 'six' | 'nine' | 'hero' | 'contact';

export const STORY_LAYOUTS: readonly StoryLayout[] = [
  'two',
  'four',
  'six',
  'nine',
  'hero',
  'contact',
];

export const STORY_LAYOUT_SLOTS: Record<StoryLayout, number> = {
  two: 2,
  four: 4,
  six: 6,
  nine: 9,
  hero: 5,
  contact: 9,
};

export interface StoryCaptionCandidate {
  timestampMs: number;
}

export interface StoryFrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MARGIN = 0.04;
const CONTACT_TOP = 0.115;
const GUTTER = 0.02;

const CONTACT_COLUMNS = 3;
const CONTACT_ROWS = 3;
/** The photograph fills this share of its cell; the rest is the caption band. */
const CONTACT_PHOTO_RATIO = 0.78;
const CONTACT_CAPTION_GAP_RATIO = 0.03;
const CONTACT_CAPTION_HEIGHT_RATIO = 0.14;

/** Typography applied to contact-sheet captions (stored as JSON on the text). */
export const CONTACT_CAPTION_TYPOGRAPHY = {
  fontSizeMm: 4,
  color: '#5b4a3a',
  fontFamily: 'Ma Shan Zheng, LXGW WenKai, Kaiti SC, serif',
  lineHeight: 1.2,
} as const;

/** Display face for the contact-sheet title (Smiley Sans / 得意黑, OFL). */
export const CONTACT_TITLE_TYPOGRAPHY = {
  fontSizeMm: 7,
  color: '#3f2f22',
  fontFamily: 'Smiley Sans, Smiley Sans Oblique, Helvetica Neue, sans-serif',
  lineHeight: 1.1,
} as const;

function gridFrames(assetIds: readonly string[], columns: number, maxRows: number): FrameInput[] {
  const count = Math.min(assetIds.length, columns * maxRows);
  if (count === 0) return [];
  const rows = Math.min(maxRows, Math.ceil(count / columns));
  const width = (1 - MARGIN * 2 - GUTTER * (columns - 1)) / columns;
  const height = (1 - MARGIN * 2 - GUTTER * (rows - 1)) / rows;
  return assetIds.slice(0, count).map((assetId, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      assetId,
      x: MARGIN + column * (width + GUTTER),
      y: MARGIN + row * (height + GUTTER),
      width,
      height,
      paddingMm: 2,
      zIndex: 0,
      locked: false,
    };
  });
}

interface ContactGrid {
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
}

/** Pick the densest pleasant grid: 2×2 for four, 3×2 for five/six, 3×3 above. */
function contactGrid(count: number): ContactGrid {
  const total = Math.max(1, Math.min(count, CONTACT_COLUMNS * CONTACT_ROWS));
  const columns = total <= 2 ? 2 : total === 4 ? 2 : CONTACT_COLUMNS;
  const rows = Math.min(CONTACT_ROWS, Math.ceil(total / columns));
  return {
    columns,
    rows,
    cellWidth: (1 - MARGIN * 2 - GUTTER * (columns - 1)) / columns,
    cellHeight: (1 - CONTACT_TOP - MARGIN - GUTTER * (rows - 1)) / rows,
  };
}

/**
 * Normalized photo rectangles for the 3x3 contact sheet. Each cell keeps a band
 * underneath the photograph for its caption, so the rectangle height is
 * `CONTACT_PHOTO_RATIO` of the cell.
 */
export function contactFrameRects(count: number): StoryFrameRect[] {
  const total = Math.max(0, Math.min(count, CONTACT_COLUMNS * CONTACT_ROWS));
  const { columns, cellWidth, cellHeight } = contactGrid(total);
  const rects: StoryFrameRect[] = [];
  for (let index = 0; index < total; index += 1) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    rects.push({
      x: MARGIN + column * (cellWidth + GUTTER),
      y: CONTACT_TOP + row * (cellHeight + GUTTER),
      width: cellWidth,
      height: cellHeight * CONTACT_PHOTO_RATIO,
    });
  }
  return rects;
}

/** Normalized caption boxes that sit in the band below each contact photo. */
export function contactCaptionRects(count: number): StoryFrameRect[] {
  const { cellHeight } = contactGrid(count);
  return contactFrameRects(count).map((frame) => ({
    x: frame.x,
    y: frame.y + frame.height + cellHeight * CONTACT_CAPTION_GAP_RATIO,
    width: frame.width,
    height: cellHeight * CONTACT_CAPTION_HEIGHT_RATIO,
  }));
}

/** `mm:ss` caption label for a story frame timestamp. */
export function formatStoryTime(timestampMs: number): string {
  const totalSeconds = Math.max(0, Math.round(timestampMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Normalized story-page frames for the chosen layout. Selected frames are
 * assigned in chronological order; surplus frames are ignored beyond the slot
 * count. The page itself supplies the physical size and DPI.
 */
export function storyFrames(layout: StoryLayout, assetIds: readonly string[]): FrameInput[] {
  if (assetIds.length < 2) return [];
  if (layout === 'hero') {
    const count = Math.min(assetIds.length, 5);
    const strip = count - 1;
    const heroHeight = 0.56;
    const stripWidth = (1 - MARGIN * 2 - GUTTER * Math.max(0, strip - 1)) / Math.max(1, strip);
    const stripY = MARGIN + heroHeight + GUTTER;
    const stripHeight = 1 - MARGIN - stripY;
    const frames: FrameInput[] = [
      {
        assetId: assetIds[0]!,
        x: MARGIN,
        y: MARGIN,
        width: 1 - MARGIN * 2,
        height: heroHeight,
        paddingMm: 2,
        zIndex: 0,
        locked: false,
      },
    ];
    for (let index = 1; index < count; index += 1) {
      frames.push({
        assetId: assetIds[index]!,
        x: MARGIN + (index - 1) * (stripWidth + GUTTER),
        y: stripY,
        width: stripWidth,
        height: stripHeight,
        paddingMm: 1.5,
        zIndex: 0,
        locked: false,
      });
    }
    return frames;
  }

  if (layout === 'contact') {
    return contactFrameRects(assetIds.length).map((rect, index) => ({
      assetId: assetIds[index]!,
      ...rect,
      paddingMm: 1.5,
      fit: 'contain',
      zIndex: 0,
      locked: false,
    }));
  }

  const columns = layout === 'nine' ? 3 : 2;
  const rows = layout === 'two' ? 1 : layout === 'four' ? 2 : 3;
  return gridFrames(assetIds, columns, rows);
}

/**
 * Text elements that belong with the chosen layout. Only the contact sheet
 * carries text today: one timestamp caption per selected candidate, placed in
 * the band under the matching photograph. Other layouts return no texts.
 */
export function storyTexts(
  layout: StoryLayout,
  candidates: readonly StoryCaptionCandidate[],
  options: { title?: string } = {},
): TextInput[] {
  if (layout !== 'contact' || candidates.length < 2) return [];
  const ordered = [...candidates].toSorted((left, right) => left.timestampMs - right.timestampMs);
  const texts: TextInput[] = [];
  const title = options.title?.trim();
  if (title) {
    texts.push({
      kind: 'title',
      content: title,
      positionX: MARGIN,
      positionY: 0.035,
      width: 1 - MARGIN * 2,
      height: 0.055,
      alignment: 'center',
      typography: { ...CONTACT_TITLE_TYPOGRAPHY },
    });
  }
  texts.push(
    ...contactCaptionRects(ordered.length).map((rect, index) => ({
      kind: 'caption' as const,
      content: formatStoryTime(ordered[index]!.timestampMs),
      positionX: rect.x,
      positionY: rect.y,
      width: rect.width,
      height: rect.height,
      alignment: 'center' as const,
      typography: { ...CONTACT_CAPTION_TYPOGRAPHY },
    })),
  );
  return texts;
}
