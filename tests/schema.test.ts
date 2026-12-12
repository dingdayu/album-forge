import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import * as schema from '@/lib/db/schema';

const CORE_TABLES = [
  schema.albumProjects,
  schema.albumPages,
  schema.albumProjectAssets,
  schema.photoAssets,
  schema.photoMetadata,
  schema.photoTransformations,
  schema.photoFrames,
  schema.layoutTemplates,
  schema.textElements,
  schema.aiAnalyses,
  schema.exportJobs,
  schema.appSettings,
];

describe('database schema', () => {
  it('contains all album-production entities', () => {
    expect(CORE_TABLES.map((table) => getTableName(table)).toSorted()).toEqual(
      [
        'album_projects',
        'album_pages',
        'album_project_assets',
        'photo_assets',
        'photo_metadata',
        'photo_transformations',
        'photo_frames',
        'layout_templates',
        'text_elements',
        'ai_analyses',
        'export_jobs',
        'app_settings',
      ].toSorted(),
    );
  });

  it('stores layout geometry as millimetres and normalized coordinates', () => {
    const projectColumns = getTableConfig(schema.albumProjects).columns.map(
      (column) => column.name,
    );
    expect(projectColumns).toEqual(
      expect.arrayContaining(['page_width_mm', 'page_height_mm', 'dpi', 'bleed_mm', 'revision']),
    );

    const frameColumns = getTableConfig(schema.photoFrames).columns.map((column) => column.name);
    expect(frameColumns).toEqual(
      expect.arrayContaining(['x', 'y', 'width', 'height', 'photo_width_mm', 'photo_height_mm']),
    );
  });

  it('stores a nullable per-frame edit recipe', () => {
    const recipe = getTableConfig(schema.photoFrames).columns.find(
      (column) => column.name === 'recipe',
    );
    expect(recipe).toBeDefined();
    expect(recipe?.columnType).toBe('PgJsonb');
    expect(recipe?.notNull).toBe(false);
  });

  it('enforces important invariants with check constraints', () => {
    expect(getTableConfig(schema.photoTransformations).checks.length).toBeGreaterThan(0);
    expect(getTableConfig(schema.textElements).checks.length).toBeGreaterThan(0);
    expect(getTableConfig(schema.photoFrames).checks.length).toBeGreaterThan(0);
    expect(getTableConfig(schema.photoFrames).checks.map((check) => check.name)).toContain(
      'ck_photo_frames_bounds',
    );
  });

  it('keeps AI results separate and cacheable', () => {
    const config = getTableConfig(schema.aiAnalyses);
    const cacheIndex = config.indexes.find(
      (index) => index.config.name === 'uq_ai_analyses_cache_key',
    );
    expect(cacheIndex?.config.unique).toBe(true);
    expect(config.columns.map((column) => column.name)).toContain('input_hash');
  });
});
