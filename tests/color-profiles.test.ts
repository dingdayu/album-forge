import { describe, expect, it } from 'vitest';

import { listColorProfiles } from '@/lib/export/profiles';

describe('color profile registry', () => {
  it('always exposes sRGB and generic CMYK', async () => {
    const profiles = await listColorProfiles();
    expect(profiles.map((profile) => profile.id)).toEqual([
      'srgb',
      'generic-cmyk',
      'fogra39',
      'gracol',
      'japan-color',
    ]);
    expect(profiles[0]).toMatchObject({ available: true, source: 'runtime' });
    expect(profiles[1]).toMatchObject({ available: true, source: 'runtime' });
  });
});
