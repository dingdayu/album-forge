import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { describe, expect, it } from 'vitest';

import { loadEnv } from '@/lib/config/env';

describe('.env.example', () => {
  it('parses into a valid application configuration', () => {
    const parsed = parseEnv(readFileSync('.env.example', 'utf8'));
    const env = loadEnv({ ...parsed, NODE_ENV: 'test' });

    expect(env.STORAGE_BACKEND).toBe('local');
    expect(env.filesystemRoots).toEqual([
      { id: 'photos', label: 'Photo Library', path: '/photos', readOnly: true },
    ]);
    expect(env.S3_BUCKET).toBe('albumforge');
    expect(env.aiConfigured).toBe(false);
  });
});
