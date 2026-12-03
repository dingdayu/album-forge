import { describe, expect, it } from 'vitest';

import {
  backendForVendor,
  parseNvidiaSmiOutput,
  selectAccelerator,
  type Accelerator,
} from '@/lib/system/capabilities';

const cuda0: Accelerator = {
  id: 'nvidia:0',
  vendor: 'nvidia',
  name: 'NVIDIA GeForce RTX 4090',
  backends: ['cuda'],
  memoryMb: 24564,
  source: 'nvidia-smi',
};

const cuda1: Accelerator = {
  id: 'nvidia:1',
  vendor: 'nvidia',
  name: 'NVIDIA GeForce RTX 4090 (2)',
  backends: ['cuda'],
  memoryMb: 24564,
  source: 'nvidia-smi',
};

const rocm: Accelerator = {
  id: 'amd:card0',
  vendor: 'amd',
  name: 'AMD Radeon RX 7900 XTX',
  backends: ['rocm'],
  source: 'sysfs',
};

describe('parseNvidiaSmiOutput', () => {
  it('returns nothing for empty output', () => {
    expect(parseNvidiaSmiOutput('')).toEqual([]);
    expect(parseNvidiaSmiOutput('   \n\n')).toEqual([]);
  });

  it('parses a single GPU', () => {
    expect(parseNvidiaSmiOutput('0, NVIDIA GeForce RTX 4090, 24564\n')).toEqual([
      {
        id: 'nvidia:0',
        vendor: 'nvidia',
        name: 'NVIDIA GeForce RTX 4090',
        backends: ['cuda'],
        memoryMb: 24564,
        source: 'nvidia-smi',
      },
    ]);
  });

  it('parses multiple GPUs and handles CRLF', () => {
    const parsed = parseNvidiaSmiOutput(
      '0, NVIDIA GeForce RTX 4090, 24564\r\n1, NVIDIA GeForce RTX 3090, 24268\r\n',
    );
    expect(parsed.map((gpu) => gpu.id)).toEqual(['nvidia:0', 'nvidia:1']);
    expect(parsed.map((gpu) => gpu.memoryMb)).toEqual([24564, 24268]);
  });

  it('keeps commas and extra spaces inside the GPU name', () => {
    const parsed = parseNvidiaSmiOutput('0, NVIDIA RTX A6000, Ampere, 49140\n');
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.name).toBe('NVIDIA RTX A6000, Ampere');
    expect(parsed[0]?.memoryMb).toBe(49140);
  });

  it('omits memory when the total is not numeric', () => {
    const parsed = parseNvidiaSmiOutput('0, NVIDIA A100, N/A\n');
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.memoryMb).toBeUndefined();
  });

  it('skips malformed lines', () => {
    expect(
      parseNvidiaSmiOutput(
        [
          'No devices were found',
          'x, NVIDIA GPU, 1024',
          '0, NVIDIA GPU',
          '0, , 1024',
          '0, NVIDIA GPU, 1024',
        ].join('\n'),
      ),
    ).toEqual([
      {
        id: 'nvidia:0',
        vendor: 'nvidia',
        name: 'NVIDIA GPU',
        backends: ['cuda'],
        memoryMb: 1024,
        source: 'nvidia-smi',
      },
    ]);
  });
});

describe('backendForVendor', () => {
  it('maps known vendors to their compute backend', () => {
    expect(backendForVendor('nvidia')).toBe('cuda');
    expect(backendForVendor('NVIDIA')).toBe('cuda');
    expect(backendForVendor(' amd ')).toBe('rocm');
    expect(backendForVendor('intel')).toBe('openvino');
    expect(backendForVendor('apple')).toBe('coreml');
  });

  it('falls back to CPU for unknown or empty vendors', () => {
    expect(backendForVendor('other')).toBe('cpu');
    expect(backendForVendor('qualcomm')).toBe('cpu');
    expect(backendForVendor('')).toBe('cpu');
  });
});

describe('selectAccelerator', () => {
  it('prefers CUDA over ROCm in auto mode regardless of detection order', () => {
    const selection = selectAccelerator([rocm, cuda0], 'auto');
    expect(selection.backend).toBe('cuda');
    expect(selection.device).toBe('nvidia:0');
    expect(selection.source).toBe('auto');
    expect(selection.available).toBe(true);
  });

  it('falls back to CPU when auto mode finds no accelerator', () => {
    const selection = selectAccelerator([], 'auto');
    expect(selection.backend).toBe('cpu');
    expect(selection.device).toBeNull();
    expect(selection.available).toBe(true);
    expect(selection.notes.join(' ')).toMatch(/CPU/);
  });

  it('lets an env-forced CPU win over detected GPUs', () => {
    const selection = selectAccelerator([cuda0, rocm], 'cpu');
    expect(selection.backend).toBe('cpu');
    expect(selection.device).toBeNull();
    expect(selection.source).toBe('env');
    expect(selection.available).toBe(true);
  });

  it('treats "none" like CPU', () => {
    const selection = selectAccelerator([cuda0], 'none');
    expect(selection.backend).toBe('cpu');
    expect(selection.source).toBe('env');
    expect(selection.available).toBe(true);
  });

  it('selects a matching forced backend', () => {
    const selection = selectAccelerator([rocm], 'rocm');
    expect(selection.backend).toBe('rocm');
    expect(selection.device).toBe('amd:card0');
    expect(selection.available).toBe(true);
  });

  it('reports a forced backend with no matching device as unavailable', () => {
    const selection = selectAccelerator([rocm], 'cuda');
    expect(selection.backend).toBe('cuda');
    expect(selection.device).toBeNull();
    expect(selection.source).toBe('env');
    expect(selection.available).toBe(false);
    expect(selection.notes.join(' ')).toMatch(/no matching accelerator/i);
  });

  it('matches a forced device by accelerator id', () => {
    const selection = selectAccelerator([cuda0, cuda1], 'cuda', 'nvidia:1');
    expect(selection.device).toBe('nvidia:1');
    expect(selection.available).toBe(true);
  });

  it('matches a forced device by index', () => {
    expect(selectAccelerator([cuda0, cuda1], 'cuda', '1').device).toBe('nvidia:1');
    expect(selectAccelerator([cuda0, cuda1], 'cuda', 'nvidia:0').device).toBe('nvidia:0');
  });

  it('matches a forced device by vendor', () => {
    expect(selectAccelerator([cuda0, rocm], 'rocm', 'amd').device).toBe('amd:card0');
  });

  it('honours GPU_DEVICE in auto mode', () => {
    const selection = selectAccelerator([cuda0, cuda1], 'auto', '1');
    expect(selection.backend).toBe('cuda');
    expect(selection.device).toBe('nvidia:1');
    expect(selection.available).toBe(true);
  });

  it('does not claim a device when GPU_DEVICE is unknown', () => {
    const selection = selectAccelerator([cuda0], 'cuda', 'nvidia:9');
    expect(selection.backend).toBe('cuda');
    expect(selection.available).toBe(false);
    expect(selection.notes.join(' ')).toMatch(/did not match/i);
  });

  it('refuses a device that lacks the forced backend', () => {
    const selection = selectAccelerator([cuda0], 'rocm', 'nvidia:0');
    expect(selection.backend).toBe('rocm');
    expect(selection.device).toBe('nvidia:0');
    expect(selection.available).toBe(false);
    expect(selection.notes.join(' ')).toMatch(/does not expose the rocm backend/i);
  });
});
