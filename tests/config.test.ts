import { describe, expect, it } from 'vitest';

import { loadEnv, parseFilesystemRoots } from '@/lib/config/env';

describe('environment configuration', () => {
  it('applies safe local defaults', () => {
    const env = loadEnv({ NODE_ENV: 'test' });
    expect(env.environment).toBe('test');
    expect(env.STORAGE_BACKEND).toBe('local');
    expect(env.filesystemRoots).toEqual([]);
    expect(env.aiConfigured).toBe(false);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
  });

  it('parses filesystem roots from JSON', () => {
    const roots = parseFilesystemRoots(
      '[{"id":"photos","label":"Library","path":"/photos","readOnly":false}]',
    );
    expect(roots).toEqual([{ id: 'photos', label: 'Library', path: '/photos', readOnly: false }]);
    expect(parseFilesystemRoots('[]')).toEqual([]);
  });

  it('rejects duplicate root ids', () => {
    expect(() =>
      parseFilesystemRoots(
        '[{"id":"photos","label":"A","path":"/a"},{"id":"photos","label":"B","path":"/b"}]',
      ),
    ).toThrow(/duplicate/i);
  });

  it('rejects invalid root JSON and unsafe ids', () => {
    expect(() => parseFilesystemRoots('not-json')).toThrow(/valid JSON/i);
    expect(() => parseFilesystemRoots('[{"id":"../escape","label":"Bad","path":"/x"}]')).toThrow(
      /invalid/i,
    );
  });

  it('parses booleans and overrides the environment', () => {
    const env = loadEnv({
      NODE_ENV: 'development',
      APP_ENV: 'production',
      S3_FORCE_PATH_STYLE: 'false',
    });
    expect(env.environment).toBe('production');
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
  });

  it('requires a bucket for the S3 backend', () => {
    expect(() => loadEnv({ NODE_ENV: 'test', STORAGE_BACKEND: 's3', S3_BUCKET: '  ' })).toThrow(
      /S3_BUCKET/,
    );
  });

  it('reports AI as configured only when all required values are present', () => {
    const partial = loadEnv({
      NODE_ENV: 'test',
      AI_BASE_URL: 'http://litellm:4000/v1',
      AI_API_KEY: 'key',
    });
    expect(partial.aiConfigured).toBe(false);

    const complete = loadEnv({
      NODE_ENV: 'test',
      AI_BASE_URL: 'http://litellm:4000/v1',
      AI_API_KEY: 'key',
      AI_VISION_MODEL: 'vision-model',
    });
    expect(complete.aiConfigured).toBe(true);
  });
});
