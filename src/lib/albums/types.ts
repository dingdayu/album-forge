/**
 * Public album / layout-template API types.
 *
 * These shapes are the contract between the API routes and the UI; they are
 * deliberately independent of Drizzle row types and contain no `server-only`
 * imports, so clients and tests can use them freely.
 */

export type AlbumStatus = 'draft' | 'ready' | 'printed' | 'archived';
export type AlbumOrientation = 'portrait' | 'landscape';
export type TemplateCategory = 'grid' | 'mixed' | 'feature' | 'freeform' | 'blank';
export type TextKind = 'caption' | 'date' | 'title' | 'description' | 'free';
export type TextAlignment = 'left' | 'center' | 'right';

export interface AlbumSummary {
  id: string;
  name: string;
  status: AlbumStatus;
  orientation: AlbumOrientation;
  pageWidthMm: number;
  pageHeightMm: number;
  dpi: number;
  revision: number;
  pageCount: number;
  updatedAt: string;
  createdAt: string;
}

export interface FrameInput {
  id?: string;
  assetId?: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  photoWidthMm?: number | null;
  photoHeightMm?: number | null;
  paddingMm?: number;
  fit?: 'cover' | 'contain';
  border?: unknown | null;
  background?: unknown | null;
  /**
   * Frame-level edit recipe (`EditRecipeV1`, see src/lib/edit/recipe.ts), or
   * null when the photograph is shown as imported. Kept as `unknown` here so the
   * public contract does not depend on the recipe module.
   */
  recipe?: unknown | null;
  zIndex?: number;
  locked?: boolean;
}

export interface FrameDetail extends FrameInput {
  id: string;
  pageId: string;
  position: number;
}

export interface TextInput {
  id?: string;
  kind: TextKind;
  content: string;
  positionX?: number | null;
  positionY?: number | null;
  width?: number | null;
  height?: number | null;
  alignment?: TextAlignment;
  typography?: unknown | null;
}

export interface TextDetail extends TextInput {
  id: string;
  pageId: string | null;
  frameId: string | null;
}

export interface AlbumPageDetail {
  id: string;
  projectId: string;
  position: number;
  name: string | null;
  templateSlug: string | null;
  pageWidthMm: number;
  pageHeightMm: number;
  background: unknown | null;
  frames: FrameDetail[];
  texts: TextDetail[];
  createdAt: string;
  updatedAt: string;
}

export interface AlbumDetail extends AlbumSummary {
  description: string | null;
  bleedMm: number;
  safeMarginMm: number;
  background: unknown | null;
  settings: unknown | null;
  pages: AlbumPageDetail[];
}

export interface AlbumListResponse {
  items: AlbumSummary[];
  total: number;
}

export interface AlbumPageListResponse {
  items: AlbumPageDetail[];
}

export interface TemplateFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  photoWidthMm?: number | null;
  photoHeightMm?: number | null;
  paddingMm?: number;
}

export interface TemplateSummary {
  slug: string;
  name: string;
  description: string | null;
  category: TemplateCategory;
  orientation: AlbumOrientation;
  pageWidthMm: number;
  pageHeightMm: number;
  version: number;
  frameCount: number;
}

export interface TemplateDetail extends TemplateSummary {
  frames: TemplateFrame[];
}

export interface TemplateListResponse {
  items: TemplateSummary[];
}

export interface AlbumListQuery {
  limit?: number;
  offset?: number;
}

export interface TemplateListQuery {
  category?: TemplateCategory;
  orientation?: AlbumOrientation;
}
