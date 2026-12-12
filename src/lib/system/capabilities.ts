import 'server-only';

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import os from 'node:os';

import { getAiConfig } from '@/lib/ai/settings';
import { env } from '@/lib/config/env';

/**
 * Runtime capability discovery for image processing and local acceleration.
 *
 * Detection is best-effort: nothing here throws. Any probe that fails simply
 * yields fewer accelerators, and selection falls back to CPU with a note.
 * Results are cached for a minute to keep the API endpoint cheap.
 */

export type Backend = 'cpu' | 'cuda' | 'rocm' | 'openvino' | 'coreml' | 'directml';
export type GpuBackendSetting =
  'auto' | 'none' | 'cpu' | 'cuda' | 'rocm' | 'openvino' | 'coreml' | 'directml';
export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'other';

export interface Accelerator {
  id: string;
  vendor: GpuVendor;
  name: string;
  backends: Backend[];
  memoryMb?: number;
  source: 'nvidia-smi' | 'sysfs' | 'platform' | 'env';
}

export interface RuntimeCapabilities {
  node: string;
  platform: string;
  arch: string;
  cpus: number;
  totalMemoryMb: number;
}

export interface ImageFormatCapability {
  name: string;
  input: boolean | null;
  output: boolean | null;
}

export interface ImageCapabilities {
  sharpVersion: string | null;
  libvipsVersion: string | null;
  proxyMaxDimension: number;
  supportedInputFormats: string[];
  formats: ImageFormatCapability[];
  notes: string[];
}

export interface CapabilitySelection {
  backend: Backend;
  device: string | null;
  source: 'auto' | 'env';
  available: boolean;
  notes: string[];
}

export interface WorkerCapabilities {
  configured: boolean;
  urlHost: string | null;
}

export interface AiCapabilities {
  configured: boolean;
  visionModel: string | null;
  textModel: string | null;
}

export interface SystemCapabilities {
  runtime: RuntimeCapabilities;
  image: ImageCapabilities;
  accelerators: Accelerator[];
  selection: CapabilitySelection;
  worker: WorkerCapabilities;
  ai: AiCapabilities;
  generatedAt: string;
}

export const PROXY_MAX_DIMENSION = 2560;
const SUPPORTED_INPUT_FORMATS = ['jpeg', 'png', 'webp', 'tiff', 'heif', 'avif'] as const;

const NVIDIA_SMI_ARGS = ['--query-gpu=index,name,memory.total', '--format=csv,noheader,nounits'];

const AUTO_PREFERENCE: readonly Backend[] = ['cuda', 'rocm', 'coreml', 'openvino', 'directml'];

const CACHE_TTL_MS = 60_000;

interface CapabilityCacheEntry {
  value: SystemCapabilities;
  expiresAt: number;
}

const globalCacheHolder = globalThis as typeof globalThis & {
  albumForgeSystemCapabilities?: CapabilityCacheEntry;
};
let moduleCache: CapabilityCacheEntry | null = null;

export async function getSystemCapabilities(): Promise<SystemCapabilities> {
  const cached = readCache(Date.now());
  if (cached) {
    return cached;
  }

  let value: SystemCapabilities;
  try {
    value = await detectSystemCapabilities();
  } catch {
    value = buildFallbackCapabilities();
  }

  writeCache(value, Date.now());
  return value;
}

/** Parse `nvidia-smi --query-gpu=index,name,memory.total --format=csv,noheader,nounits`. */
export function parseNvidiaSmiOutput(output: string): Accelerator[] {
  if (!output) {
    return [];
  }

  const accelerators: Accelerator[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const parts = line.split(',').map((part) => part.trim());
    if (parts.length < 3) {
      continue;
    }

    const indexText = parts[0] ?? '';
    if (!/^\d+$/.test(indexText)) {
      continue;
    }

    const memoryText = parts[parts.length - 1] ?? '';
    // GPU names may contain commas (nvidia-smi quotes them), so everything
    // between the index and the trailing memory column is the name.
    const name = parts
      .slice(1, -1)
      .join(', ')
      .replace(/^"(.*)"$/, '$1')
      .trim();
    if (!name) {
      continue;
    }

    const accelerator: Accelerator = {
      id: `nvidia:${indexText}`,
      vendor: 'nvidia',
      name,
      backends: ['cuda'],
      source: 'nvidia-smi',
    };

    const memoryMb = Number.parseInt(memoryText, 10);
    if (Number.isFinite(memoryMb) && memoryMb > 0) {
      accelerator.memoryMb = memoryMb;
    }

    accelerators.push(accelerator);
  }

  return accelerators;
}

/** Map a detected vendor name to its native compute backend. */
export function backendForVendor(vendor: string): Backend {
  switch (vendor.trim().toLowerCase()) {
    case 'nvidia':
      return 'cuda';
    case 'amd':
      return 'rocm';
    case 'intel':
      return 'openvino';
    case 'apple':
      return 'coreml';
    default:
      return 'cpu';
  }
}

/**
 * Choose a backend/device from the detected accelerators.
 *
 * `forcedBackend` mirrors GPU_BACKEND (`auto` probes/prefers, `cpu`/`none`
 * disable acceleration, a concrete backend is authoritative). When a concrete
 * backend is forced without a matching device we still report it but mark
 * `available: false` — hardware is never invented.
 */
export function selectAccelerator(
  accelerators: Accelerator[],
  forcedBackend: GpuBackendSetting = 'auto',
  forcedDevice: string | null = null,
): CapabilitySelection {
  const device = forcedDevice?.trim() || null;

  if (forcedBackend === 'none' || forcedBackend === 'cpu') {
    return {
      backend: 'cpu',
      device: null,
      source: 'env',
      available: true,
      notes: ['GPU acceleration disabled by GPU_BACKEND; using CPU.'],
    };
  }

  if (forcedBackend === 'auto') {
    const notes: string[] = [];

    if (device) {
      const match = findAccelerator(accelerators, device);
      if (match) {
        const backend = match.backends[0] ?? backendForVendor(match.vendor);
        return {
          backend,
          device: match.id,
          source: 'auto',
          available: true,
          notes: [`Selected ${match.name} via GPU_DEVICE=${device}.`],
        };
      }
      notes.push(`GPU_DEVICE=${device} did not match a detected accelerator.`);
    }

    for (const backend of AUTO_PREFERENCE) {
      const match = accelerators.find((accelerator) => accelerator.backends.includes(backend));
      if (match) {
        return {
          backend,
          device: match.id,
          source: 'auto',
          available: true,
          notes: [...notes, `Selected ${backend} accelerator: ${match.name}.`],
        };
      }
    }

    return {
      backend: 'cpu',
      device: null,
      source: 'auto',
      available: true,
      notes: [...notes, 'No supported GPU backend detected; using CPU.'],
    };
  }

  const requested = forcedBackend;

  if (device) {
    const match = findAccelerator(accelerators, device);
    if (!match) {
      return {
        backend: requested,
        device,
        source: 'env',
        available: false,
        notes: [
          `GPU_DEVICE=${device} did not match a detected accelerator.`,
          `GPU_BACKEND=${requested} requested but device ${device} was not detected.`,
        ],
      };
    }

    if (!match.backends.includes(requested)) {
      return {
        backend: requested,
        device: match.id,
        source: 'env',
        available: false,
        notes: [`${match.name} does not expose the ${requested} backend.`],
      };
    }

    return {
      backend: requested,
      device: match.id,
      source: 'env',
      available: true,
      notes: [`Selected ${match.name} via GPU_DEVICE=${device}.`],
    };
  }

  const match = accelerators.find((accelerator) => accelerator.backends.includes(requested));
  if (match) {
    return {
      backend: requested,
      device: match.id,
      source: 'env',
      available: true,
      notes: [`Selected ${requested} accelerator: ${match.name}.`],
    };
  }

  return {
    backend: requested,
    device: null,
    source: 'env',
    available: false,
    notes: [
      `GPU_BACKEND=${requested} requested but no matching accelerator was detected; hardware not verified.`,
    ],
  };
}

async function detectSystemCapabilities(): Promise<SystemCapabilities> {
  const detectionNotes: string[] = [];
  const setting: GpuBackendSetting = env.GPU_BACKEND;
  const forcedDevice = env.GPU_DEVICE?.trim() || null;

  const image = await getImageCapabilities();
  let accelerators: Accelerator[] = [];

  if (setting === 'cpu' || setting === 'none') {
    detectionNotes.push('GPU detection skipped because GPU_BACKEND disables acceleration.');
  } else {
    accelerators = await detectAccelerators(setting, env.GPU_PROBE_TIMEOUT_MS, detectionNotes);
  }

  if (process.platform === 'win32' && accelerators.length === 0) {
    detectionNotes.push(
      'DirectML may be available on Windows, but no named GPU device was detected.',
    );
  }

  const selected = selectAccelerator(accelerators, setting, forcedDevice);

  return {
    runtime: getRuntimeCapabilities(),
    image,
    accelerators,
    selection: { ...selected, notes: [...detectionNotes, ...selected.notes] },
    worker: getWorkerCapabilities(),
    ai: {
      configured: getAiConfig().configured,
      visionModel: getAiConfig().visionModel || null,
      textModel: getAiConfig().textModel || null,
    },
    generatedAt: new Date().toISOString(),
  };
}

function getRuntimeCapabilities(): RuntimeCapabilities {
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus().length,
    totalMemoryMb: Math.round(os.totalmem() / 1_048_576),
  };
}

async function getImageCapabilities(): Promise<ImageCapabilities> {
  const notes: string[] = [];
  let sharpVersion: string | null = null;
  let libvipsVersion: string | null = null;
  const formats: ImageFormatCapability[] = SUPPORTED_INPUT_FORMATS.map((name) => ({
    name,
    input: null,
    output: null,
  }));

  try {
    // Loaded lazily so the pure helpers above can be used without native sharp.
    const imported = await import('sharp');
    const sharp = imported.default;
    const versions = sharp.versions as Record<string, string | undefined>;
    sharpVersion = versions.sharp ?? null;
    libvipsVersion = versions.vips ?? null;

    const table = sharp.format as unknown as Record<
      string,
      { input?: { buffer?: boolean }; output?: { buffer?: boolean } } | undefined
    >;

    for (const format of formats) {
      // sharp exposes AVIF support through the `heif` entry.
      const key = format.name === 'avif' ? 'heif' : format.name;
      const entry = table[key];
      format.input = typeof entry?.input?.buffer === 'boolean' ? entry.input.buffer : null;
      format.output = typeof entry?.output?.buffer === 'boolean' ? entry.output.buffer : null;
    }
  } catch {
    notes.push('sharp metadata could not be loaded; image format support is unknown.');
  }

  return {
    sharpVersion,
    libvipsVersion,
    proxyMaxDimension: PROXY_MAX_DIMENSION,
    supportedInputFormats: [...SUPPORTED_INPUT_FORMATS],
    formats,
    notes,
  };
}

async function detectAccelerators(
  setting: GpuBackendSetting,
  timeoutMs: number,
  notes: string[],
): Promise<Accelerator[]> {
  const wantsNvidia = setting === 'auto' || setting === 'cuda' || setting === 'directml';
  const wantsAmd = setting === 'auto' || setting === 'rocm';
  const wantsIntel = setting === 'auto' || setting === 'openvino';
  const wantsApple = setting === 'auto' || setting === 'coreml';

  if (process.platform === 'linux') {
    return detectLinuxAccelerators({ wantsNvidia, wantsAmd, wantsIntel, timeoutMs });
  }

  if (process.platform === 'darwin') {
    if (!wantsApple) {
      return [];
    }
    if (process.arch !== 'arm64') {
      notes.push('CoreML acceleration on macOS requires Apple Silicon (arm64); using CPU.');
      return [];
    }
    return [
      {
        id: 'apple:0',
        vendor: 'apple',
        name: os.cpus()[0]?.model?.trim() || 'Apple Silicon',
        backends: ['coreml'],
        memoryMb: Math.round(os.totalmem() / 1_048_576),
        source: 'platform',
      },
    ];
  }

  if (process.platform === 'win32') {
    if (!wantsNvidia) {
      return [];
    }
    const output = await probeNvidiaSmi(timeoutMs);
    return output === null ? [] : parseNvidiaSmiOutput(output);
  }

  return [];
}

async function detectLinuxAccelerators(options: {
  wantsNvidia: boolean;
  wantsAmd: boolean;
  wantsIntel: boolean;
  timeoutMs: number;
}): Promise<Accelerator[]> {
  const accelerators: Accelerator[] = [];

  if (options.wantsNvidia) {
    const output = await probeNvidiaSmi(options.timeoutMs);
    if (output !== null) {
      accelerators.push(...parseNvidiaSmiOutput(output));
    }
  }

  // ROCm compute needs the kernel interface or a ROCm installation.
  const rocmPresent = options.wantsAmd && (existsSync('/dev/kfd') || existsSync('/opt/rocm'));

  if (options.wantsAmd || options.wantsIntel) {
    const sysfsAccelerators = await readLinuxDrmAccelerators({
      amd: options.wantsAmd,
      intel: options.wantsIntel,
      rocmPresent,
    });
    accelerators.push(...sysfsAccelerators);
  }

  if (options.wantsAmd && rocmPresent && !accelerators.some((item) => item.vendor === 'amd')) {
    accelerators.push({
      id: 'amd:0',
      vendor: 'amd',
      name: 'AMD GPU',
      backends: ['rocm'],
      source: 'sysfs',
    });
  }

  return accelerators;
}

async function readLinuxDrmAccelerators(options: {
  amd: boolean;
  intel: boolean;
  rocmPresent: boolean;
}): Promise<Accelerator[]> {
  let entries: string[];
  try {
    entries = await readdir('/sys/class/drm');
  } catch {
    return [];
  }

  const accelerators: Accelerator[] = [];
  for (const entry of entries.toSorted()) {
    if (!/^card\d+$/.test(entry)) {
      continue;
    }

    const deviceDir = `/sys/class/drm/${entry}/device`;
    const vendorId = (await readTextFile(`${deviceDir}/vendor`))?.trim().toLowerCase() ?? null;

    if (vendorId === '0x1002' && options.amd && options.rocmPresent) {
      const name =
        (await readTextFile(`${deviceDir}/product_name`))?.trim() ||
        (await readUeventProductName(deviceDir)) ||
        'AMD GPU';
      accelerators.push({
        id: `amd:${entry}`,
        vendor: 'amd',
        name,
        backends: ['rocm'],
        source: 'sysfs',
      });
      continue;
    }

    if (vendorId === '0x8086' && options.intel) {
      const name =
        (await readTextFile(`${deviceDir}/product_name`))?.trim() ||
        (await readUeventProductName(deviceDir)) ||
        'Intel GPU';
      accelerators.push({
        id: `intel:${entry}`,
        vendor: 'intel',
        name,
        backends: ['openvino'],
        source: 'sysfs',
      });
    }
  }

  return accelerators;
}

async function readUeventProductName(deviceDir: string): Promise<string | null> {
  const uevent = await readTextFile(`${deviceDir}/uevent`);
  if (!uevent) {
    return null;
  }

  for (const line of uevent.split(/\r?\n/)) {
    const match = /^PRODUCT_NAME=(.+)$/.exec(line.trim());
    const value = match?.[1]?.trim();
    if (value) {
      return value;
    }
  }

  return null;
}

async function readTextFile(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

function probeNvidiaSmi(timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'nvidia-smi',
      NVIDIA_SMI_ARGS,
      { timeout: timeoutMs, maxBuffer: 64 * 1024, windowsHide: true },
      (error, stdout) => {
        resolve(error ? null : String(stdout));
      },
    );
  });
}

function findAccelerator(accelerators: Accelerator[], device: string): Accelerator | null {
  const wanted = device.trim().toLowerCase();
  if (!wanted) {
    return null;
  }

  const exact = accelerators.find((accelerator) => accelerator.id.toLowerCase() === wanted);
  if (exact) {
    return exact;
  }

  if (/^\d+$/.test(wanted)) {
    return accelerators[Number(wanted)] ?? null;
  }

  const vendorIndex = /^([a-z]+):(\d+)$/.exec(wanted);
  if (vendorIndex) {
    const vendor = vendorIndex[1];
    const indexText = vendorIndex[2];
    if (vendor && indexText !== undefined) {
      const matches = accelerators.filter(
        (accelerator) =>
          accelerator.vendor === vendor || accelerator.id.toLowerCase().startsWith(`${vendor}:`),
      );
      return matches[Number(indexText)] ?? null;
    }
  }

  const byVendor = accelerators.find((accelerator) => accelerator.vendor === wanted);
  if (byVendor) {
    return byVendor;
  }

  return accelerators.find((accelerator) => accelerator.id.toLowerCase().includes(wanted)) ?? null;
}

function getWorkerCapabilities(): WorkerCapabilities {
  const raw = env.GPU_WORKER_URL?.trim();
  if (!raw) {
    return { configured: false, urlHost: null };
  }

  try {
    // Never expose credentials or the full URL; host only.
    const host = new URL(raw).host;
    return { configured: true, urlHost: host || null };
  } catch {
    return { configured: true, urlHost: null };
  }
}

function buildFallbackCapabilities(): SystemCapabilities {
  const image: ImageCapabilities = {
    sharpVersion: null,
    libvipsVersion: null,
    proxyMaxDimension: PROXY_MAX_DIMENSION,
    supportedInputFormats: [...SUPPORTED_INPUT_FORMATS],
    formats: SUPPORTED_INPUT_FORMATS.map((name) => ({ name, input: null, output: null })),
    notes: ['capability detection failed'],
  };

  return {
    runtime: getRuntimeCapabilities(),
    image,
    accelerators: [],
    selection: {
      backend: 'cpu',
      device: null,
      source: 'auto',
      available: true,
      notes: ['Capability detection failed; using CPU.'],
    },
    worker: getWorkerCapabilities(),
    ai: {
      configured: getAiConfig().configured,
      visionModel: getAiConfig().visionModel || null,
      textModel: getAiConfig().textModel || null,
    },
    generatedAt: new Date().toISOString(),
  };
}

function readCache(now: number): SystemCapabilities | null {
  if (moduleCache && moduleCache.expiresAt > now) {
    return moduleCache.value;
  }

  if (env.environment !== 'production') {
    const globalEntry = globalCacheHolder.albumForgeSystemCapabilities;
    if (globalEntry && globalEntry.expiresAt > now) {
      moduleCache = globalEntry;
      return globalEntry.value;
    }
  }

  return null;
}

function writeCache(value: SystemCapabilities, now: number): void {
  const entry: CapabilityCacheEntry = { value, expiresAt: now + CACHE_TTL_MS };
  moduleCache = entry;
  if (env.environment !== 'production') {
    globalCacheHolder.albumForgeSystemCapabilities = entry;
  }
}
