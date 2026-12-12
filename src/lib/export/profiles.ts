import 'server-only';

import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

import { env } from '@/lib/config/env';

import { iccProfile } from './color';

export const COLOR_PROFILE_IDS = [
  'srgb',
  'generic-cmyk',
  'fogra39',
  'gracol',
  'japan-color',
] as const;

export type ColorProfileId = (typeof COLOR_PROFILE_IDS)[number];

export interface ColorProfileInfo {
  id: ColorProfileId;
  name: string;
  identifier: string;
  available: boolean;
  source: 'runtime' | 'file' | 'missing';
  note: string;
}

const NAMED_PROFILES: Record<
  Exclude<ColorProfileId, 'srgb' | 'generic-cmyk'>,
  { name: string; identifier: string; file: string; envPath?: string }
> = {
  fogra39: {
    name: 'FOGRA39 (ISO Coated v2)',
    identifier: 'FOGRA39',
    file: 'FOGRA39L_coated.icc',
    envPath: 'ICC_PROFILE_FOGRA39',
  },
  gracol: {
    name: 'GRACoL 2013 (CRPC6)',
    identifier: 'GRACoL2013_CRPC6',
    file: 'GRACoL2013_CRPC6.icc',
    envPath: 'ICC_PROFILE_GRACOL',
  },
  'japan-color': {
    name: 'Japan Color 2011 Coated',
    identifier: 'JapanColor2011Coated',
    file: 'JapanColor2011Coated.icc',
    envPath: 'ICC_PROFILE_JAPAN_COLOR',
  },
};

function configuredPath(id: Exclude<ColorProfileId, 'srgb' | 'generic-cmyk'>): string | null {
  const profile = NAMED_PROFILES[id];
  const direct = profile.envPath ? (process.env[profile.envPath] ?? '').trim() : '';
  if (direct) return direct;
  const directory = env.ICC_PROFILE_DIR?.trim();
  return directory ? path.join(directory, profile.file) : null;
}

async function fileExists(file: string | null): Promise<boolean> {
  if (!file) return false;
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

export async function listColorProfiles(): Promise<ColorProfileInfo[]> {
  const profiles: ColorProfileInfo[] = [
    {
      id: 'srgb',
      name: 'sRGB IEC61966-2.1',
      identifier: 'sRGB IEC61966-2.1',
      available: true,
      source: 'runtime',
      note: 'Embedded from the sharp/lcms runtime.',
    },
    {
      id: 'generic-cmyk',
      name: 'Generic CMYK',
      identifier: 'Generic CMYK',
      available: true,
      source: 'runtime',
      note: 'Generic device CMYK from the sharp/lcms runtime; not a press profile.',
    },
  ];

  for (const id of Object.keys(NAMED_PROFILES) as Array<
    Exclude<ColorProfileId, 'srgb' | 'generic-cmyk'>
  >) {
    const profile = NAMED_PROFILES[id];
    const file = configuredPath(id);
    const available = await fileExists(file);
    profiles.push({
      id,
      name: profile.name,
      identifier: profile.identifier,
      available,
      source: available ? 'file' : 'missing',
      note: available
        ? 'Provided by ICC_PROFILE_DIR / ICC_PROFILE_* and not bundled with AlbumForge.'
        : 'No ICC file configured. Add it through ICC_PROFILE_DIR or the matching ICC_PROFILE_* variable.',
    });
  }

  return profiles;
}

export async function loadColorProfile(id: ColorProfileId): Promise<Buffer> {
  if (id === 'srgb' || id === 'generic-cmyk') {
    return iccProfile(id === 'srgb' ? 'srgb' : 'cmyk');
  }
  const file = configuredPath(id);
  if (!(await fileExists(file))) {
    throw new Error(`ICC profile ${id} is not configured`);
  }
  return readFile(file as string);
}

export async function colorProfileInfo(id: ColorProfileId): Promise<ColorProfileInfo> {
  const profiles = await listColorProfiles();
  const profile = profiles.find((candidate) => candidate.id === id);
  if (!profile) throw new Error(`unknown ICC profile ${id}`);
  return profile;
}
