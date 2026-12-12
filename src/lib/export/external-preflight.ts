import 'server-only';

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const DETECT_TIMEOUT_MS = 1_500;
const VALIDATE_TIMEOUT_MS = 60_000;

export interface ExternalPreflightResult {
  available: boolean;
  passed: boolean;
  tool: 'verapdf' | null;
  output: string | null;
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function resolveVerapdf(): Promise<string | null> {
  const configured = process.env.VERAPDF_PATH?.trim();
  if (configured) return (await exists(configured)) ? configured : null;

  try {
    await execFileAsync('verapdf', ['--version'], { timeout: DETECT_TIMEOUT_MS });
    return 'verapdf';
  } catch {
    return null;
  }
}

/**
 * Optional veraPDF validation. AlbumForge does not bundle veraPDF; when the
 * binary is on PATH or VERAPDF_PATH points at it, preflight can return a real
 * PDF/X-4 validation result instead of the structural-only report.
 */
export async function runVerapdf(bytes: Uint8Array): Promise<ExternalPreflightResult> {
  const binary = await resolveVerapdf();
  if (!binary) {
    return { available: false, passed: false, tool: null, output: null };
  }

  const file = path.join(os.tmpdir(), `albumforge-preflight-${randomUUID()}.pdf`);
  try {
    await writeFile(file, bytes);
    const result = await execFileAsync(binary, ['--format', 'text', '--flavour', '4u', file], {
      timeout: VALIDATE_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
    return {
      available: true,
      passed: true,
      tool: 'verapdf',
      output: output.slice(0, 4_000) || 'veraPDF reported a pass',
    };
  } catch (error) {
    const output =
      error && typeof error === 'object' && 'stdout' in error
        ? `${String((error as { stdout?: unknown }).stdout ?? '')}\n${String(
            (error as { stderr?: unknown }).stderr ?? '',
          )}`
        : null;
    return {
      available: true,
      passed: false,
      tool: 'verapdf',
      output: output?.trim().slice(0, 4_000) || 'veraPDF reported a failure',
    };
  } finally {
    await unlink(file).catch(() => undefined);
  }
}
