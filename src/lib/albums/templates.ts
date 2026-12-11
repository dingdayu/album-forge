import type {
  AlbumOrientation,
  TemplateCategory,
  TemplateDetail,
  TemplateFrame,
  TemplateSummary,
} from '@/lib/albums/types';

/**
 * Built-in page layouts.
 *
 * Everything here is physical-first: page sizes are millimetres and frame
 * geometry is normalized to the page trim box (0..1). Frames are designed with
 * an outer margin and gutters, and carry the approximate photo opening in mm
 * (frame size minus padding) so export code does not have to guess.
 *
 * Templates are code-defined on purpose: the `layout_templates` table is not
 * required to be seeded, and page rows only store `{ templateSlug }` in their
 * `layout` JSON.
 */

const A4_PORTRAIT = { width: 210, height: 297 } as const;
const A4_LANDSCAPE = { width: 297, height: 210 } as const;
const SQUARE_12 = { width: 304.8, height: 304.8 } as const;
const SQUARE_10 = { width: 254, height: 254 } as const;
/** 33 × 33.9 cm lay-flat page. The 5.5 cm spine is album metadata. */
const ALBUM_33 = { width: 330, height: 339 } as const;

interface MmRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FrameOptions {
  marginMm?: number;
  gutterMm?: number;
  paddingMm?: number;
}

const ROUNDING = 1_000_000;
const MIN_SIZE = 1e-6;

function round(value: number): number {
  return Math.round(value * ROUNDING) / ROUNDING;
}

/**
 * Convert a millimetre rectangle to a normalized frame. The frame is clamped to
 * the page so floating-point rounding can never push it past 0..1.
 */
function frameFromMm(
  pageWidthMm: number,
  pageHeightMm: number,
  rect: MmRect,
  paddingMm: number,
): TemplateFrame {
  let x = round(rect.x / pageWidthMm);
  let y = round(rect.y / pageHeightMm);
  let width = round(rect.width / pageWidthMm);
  let height = round(rect.height / pageHeightMm);

  if (x + width > 1) {
    width = round(1 - x);
  }
  if (y + height > 1) {
    height = round(1 - y);
  }
  // Guard against a degenerate frame sneaking in from a bad constant.
  x = Math.min(Math.max(x, 0), 1);
  y = Math.min(Math.max(y, 0), 1);
  width = Math.max(width, MIN_SIZE);
  height = Math.max(height, MIN_SIZE);

  return {
    x,
    y,
    width,
    height,
    paddingMm,
    photoWidthMm: round(Math.max(rect.width - paddingMm * 2, MIN_SIZE)),
    photoHeightMm: round(Math.max(rect.height - paddingMm * 2, MIN_SIZE)),
  };
}

function gridFrames(
  pageWidthMm: number,
  pageHeightMm: number,
  columns: number,
  rows: number,
  options: FrameOptions = {},
): TemplateFrame[] {
  const marginMm = options.marginMm ?? 6;
  const gutterMm = options.gutterMm ?? 4;
  const paddingMm = options.paddingMm ?? 2;

  const innerWidth = pageWidthMm - marginMm * 2;
  const innerHeight = pageHeightMm - marginMm * 2;
  const cellWidth = (innerWidth - gutterMm * (columns - 1)) / columns;
  const cellHeight = (innerHeight - gutterMm * (rows - 1)) / rows;

  const frames: TemplateFrame[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      frames.push(
        frameFromMm(
          pageWidthMm,
          pageHeightMm,
          {
            x: marginMm + column * (cellWidth + gutterMm),
            y: marginMm + row * (cellHeight + gutterMm),
            width: cellWidth,
            height: cellHeight,
          },
          paddingMm,
        ),
      );
    }
  }
  return frames;
}

function framesFromMm(
  pageWidthMm: number,
  pageHeightMm: number,
  rects: readonly MmRect[],
  paddingMm: number,
): TemplateFrame[] {
  return rects.map((rect) => frameFromMm(pageWidthMm, pageHeightMm, rect, paddingMm));
}

interface TemplateDefinition {
  slug: string;
  name: string;
  description: string;
  category: TemplateCategory;
  orientation: AlbumOrientation;
  pageWidthMm: number;
  pageHeightMm: number;
  frames: TemplateFrame[];
}

function defineTemplate(definition: TemplateDefinition): TemplateDetail {
  return {
    slug: definition.slug,
    name: definition.name,
    description: definition.description,
    category: definition.category,
    orientation: definition.orientation,
    pageWidthMm: definition.pageWidthMm,
    pageHeightMm: definition.pageHeightMm,
    version: 1,
    frameCount: definition.frames.length,
    frames: definition.frames,
  };
}

/** Four conventional 4×6-ish openings on A4 portrait. */
const a4PortraitFourBySixGrid: TemplateDefinition = {
  slug: 'a4-portrait-4x6-grid',
  name: 'A4 portrait · 4 × 6 grid',
  description: 'Four near-4×6 photo openings in a 2×2 grid on A4 portrait.',
  category: 'grid',
  orientation: 'portrait',
  pageWidthMm: A4_PORTRAIT.width,
  pageHeightMm: A4_PORTRAIT.height,
  frames: gridFrames(A4_PORTRAIT.width, A4_PORTRAIT.height, 2, 2, {
    marginMm: 5,
    gutterMm: 5,
    paddingMm: 2,
  }),
};

const a4PortraitNineGrid: TemplateDefinition = {
  slug: 'a4-portrait-nine-grid',
  name: 'A4 portrait · nine grid',
  description: 'Nine equal openings in a 3×3 grid on A4 portrait.',
  category: 'grid',
  orientation: 'portrait',
  pageWidthMm: A4_PORTRAIT.width,
  pageHeightMm: A4_PORTRAIT.height,
  frames: gridFrames(A4_PORTRAIT.width, A4_PORTRAIT.height, 3, 3, {
    marginMm: 6,
    gutterMm: 4,
    paddingMm: 2,
  }),
};

const squareTwelveNineGrid: TemplateDefinition = {
  slug: 'square-12-nine-grid',
  name: '12 in square · nine grid',
  description: 'Nine equal openings in a 3×3 grid on a 12 inch square page.',
  category: 'grid',
  orientation: 'portrait',
  pageWidthMm: SQUARE_12.width,
  pageHeightMm: SQUARE_12.height,
  frames: gridFrames(SQUARE_12.width, SQUARE_12.height, 3, 3, {
    marginMm: 8,
    gutterMm: 5,
    paddingMm: 3,
  }),
};

const album33NineGrid: TemplateDefinition = {
  slug: 'album-33-nine-grid',
  name: '33 × 33.9 cm · nine grid',
  description:
    'Nine equal openings in a 3×3 grid on the 33 × 33.9 cm lay-flat album page. Photos can also be exported individually at 4-inch print size.',
  category: 'grid',
  orientation: 'portrait',
  pageWidthMm: ALBUM_33.width,
  pageHeightMm: ALBUM_33.height,
  frames: gridFrames(ALBUM_33.width, ALBUM_33.height, 3, 3, {
    marginMm: 12,
    gutterMm: 8,
    paddingMm: 2,
  }),
};

const album33NineGrid4cun: TemplateDefinition = {
  slug: 'album-33-nine-grid-4cun',
  name: '33 × 33.9 cm · nine grid · exact 4-inch',
  description:
    'Nine 4-inch (76.2 × 101.6 mm) openings in a centred 3×3 grid. Each page opening matches the individual 4-inch print exactly, so the designer and the print agree.',
  category: 'grid',
  orientation: 'portrait',
  pageWidthMm: ALBUM_33.width,
  pageHeightMm: ALBUM_33.height,
  frames: framesFromMm(
    ALBUM_33.width,
    ALBUM_33.height,
    [0, 1, 2].flatMap((row) =>
      [0, 1, 2].map((column) => ({
        x: 44.7 + column * (76.2 + 6),
        y: 11.1 + row * (101.6 + 6),
        width: 76.2,
        height: 101.6,
      })),
    ),
    0,
  ),
};

const squareTwelveFeature: TemplateDefinition = {
  slug: 'square-12-feature',
  name: '12 in square · feature',
  description: 'One large feature opening with two stacked supporting photos.',
  category: 'feature',
  orientation: 'portrait',
  pageWidthMm: SQUARE_12.width,
  pageHeightMm: SQUARE_12.height,
  frames: framesFromMm(
    SQUARE_12.width,
    SQUARE_12.height,
    [
      { x: 8, y: 8, width: 190, height: 288.8 },
      { x: 203, y: 8, width: 93.8, height: 141.9 },
      { x: 203, y: 154.9, width: 93.8, height: 141.9 },
    ],
    3,
  ),
};

const squareTwelveMixed: TemplateDefinition = {
  slug: 'square-12-mixed',
  name: '12 in square · mixed',
  description: 'A split feature row above three smaller openings.',
  category: 'mixed',
  orientation: 'portrait',
  pageWidthMm: SQUARE_12.width,
  pageHeightMm: SQUARE_12.height,
  frames: framesFromMm(
    SQUARE_12.width,
    SQUARE_12.height,
    [
      { x: 8, y: 8, width: 190, height: 180 },
      { x: 203, y: 8, width: 93.8, height: 180 },
      { x: 8, y: 193, width: 92.9333, height: 103.8 },
      { x: 105.9333, y: 193, width: 92.9333, height: 103.8 },
      { x: 203.8666, y: 193, width: 92.9334, height: 103.8 },
    ],
    3,
  ),
};

const a4LandscapeFeature: TemplateDefinition = {
  slug: 'a4-landscape-feature',
  name: 'A4 landscape · feature',
  description: 'One large landscape feature with two stacked photos on the right.',
  category: 'feature',
  orientation: 'landscape',
  pageWidthMm: A4_LANDSCAPE.width,
  pageHeightMm: A4_LANDSCAPE.height,
  frames: framesFromMm(
    A4_LANDSCAPE.width,
    A4_LANDSCAPE.height,
    [
      { x: 6, y: 6, width: 180, height: 198 },
      { x: 191, y: 6, width: 100, height: 96.5 },
      { x: 191, y: 107.5, width: 100, height: 96.5 },
    ],
    2,
  ),
};

const squareTenFreeform: TemplateDefinition = {
  slug: 'square-10-freeform',
  name: '10 in square · freeform',
  description: 'Four deliberately asymmetric openings for a relaxed collage.',
  category: 'freeform',
  orientation: 'portrait',
  pageWidthMm: SQUARE_10.width,
  pageHeightMm: SQUARE_10.height,
  frames: framesFromMm(
    SQUARE_10.width,
    SQUARE_10.height,
    [
      { x: 8, y: 8, width: 150, height: 110 },
      { x: 163, y: 8, width: 83, height: 110 },
      { x: 8, y: 123, width: 83, height: 123 },
      { x: 96, y: 123, width: 150, height: 123 },
    ],
    3,
  ),
};

const a4PortraitBlank: TemplateDefinition = {
  slug: 'a4-portrait-blank',
  name: 'A4 portrait · blank',
  description: 'An empty A4 portrait page with no predefined frames.',
  category: 'blank',
  orientation: 'portrait',
  pageWidthMm: A4_PORTRAIT.width,
  pageHeightMm: A4_PORTRAIT.height,
  frames: [],
};

export const BUILTIN_TEMPLATES: readonly TemplateDetail[] = Object.freeze([
  defineTemplate(a4PortraitFourBySixGrid),
  defineTemplate(a4PortraitNineGrid),
  defineTemplate(album33NineGrid),
  defineTemplate(album33NineGrid4cun),
  defineTemplate(squareTwelveNineGrid),
  defineTemplate(squareTwelveFeature),
  defineTemplate(squareTwelveMixed),
  defineTemplate(a4LandscapeFeature),
  defineTemplate(squareTenFreeform),
  defineTemplate(a4PortraitBlank),
]);

const TEMPLATES_BY_SLUG = new Map(BUILTIN_TEMPLATES.map((template) => [template.slug, template]));

export function toTemplateSummary(template: TemplateDetail): TemplateSummary {
  return {
    slug: template.slug,
    name: template.name,
    description: template.description,
    category: template.category,
    orientation: template.orientation,
    pageWidthMm: template.pageWidthMm,
    pageHeightMm: template.pageHeightMm,
    version: template.version,
    frameCount: template.frameCount,
  };
}

export function listTemplates(
  filter: { category?: TemplateCategory; orientation?: AlbumOrientation } = {},
): TemplateSummary[] {
  return BUILTIN_TEMPLATES.filter(
    (template) =>
      (filter.category === undefined || template.category === filter.category) &&
      (filter.orientation === undefined || template.orientation === filter.orientation),
  ).map(toTemplateSummary);
}

export function getTemplate(slug: string): TemplateDetail | null {
  return TEMPLATES_BY_SLUG.get(slug) ?? null;
}

/**
 * Apply a template's frame geometry while keeping photos already placed on the
 * page. Assets map by frame order; a template with fewer frames drops the
 * surplus placements, and a template with more frames leaves the extra ones
 * empty. An explicit asset on the template frame wins.
 */
export function mergeTemplateFramesWithAssets<Frame extends { assetId?: string | null }>(
  frames: readonly Frame[],
  existingAssetIds: readonly (string | null | undefined)[],
): Frame[] {
  return frames.map((frame, index) => ({
    ...frame,
    assetId: frame.assetId ?? existingAssetIds[index] ?? null,
  }));
}
