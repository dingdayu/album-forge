import 'server-only';

import type { HealthCheck, ReadinessResponse } from '@/lib/api-types';
import { APP_VERSION } from '@/lib/app-meta';
import { env } from '@/lib/config/env';
import { pool } from '@/lib/db/client';
import { sanitizeErrorMessage } from '@/lib/errors';
import { getStorage } from '@/lib/storage';

async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs);
    });
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

function latency(started: number): number {
  return Math.round((performance.now() - started) * 100) / 100;
}

export async function checkDatabase(): Promise<HealthCheck> {
  const started = performance.now();
  try {
    await withTimeout(pool.query('select 1'), env.DB_HEALTH_TIMEOUT_MS);
    return { name: 'database', status: 'ok', latencyMs: latency(started), detail: null };
  } catch (error) {
    return {
      name: 'database',
      status: 'error',
      latencyMs: latency(started),
      detail: sanitizeErrorMessage(error),
    };
  }
}

export async function checkStorage(): Promise<HealthCheck> {
  const started = performance.now();
  try {
    await withTimeout(getStorage().check(), env.DB_HEALTH_TIMEOUT_MS);
    return { name: 'storage', status: 'ok', latencyMs: latency(started), detail: null };
  } catch (error) {
    return {
      name: 'storage',
      status: 'error',
      latencyMs: latency(started),
      detail: sanitizeErrorMessage(error),
    };
  }
}

export async function checkReadiness(): Promise<ReadinessResponse> {
  const [database, storage] = await Promise.all([checkDatabase(), checkStorage()]);
  const checks = [database, storage];
  return {
    status: checks.every((check) => check.status === 'ok') ? 'ready' : 'degraded',
    version: APP_VERSION,
    checks,
    checkedAt: new Date().toISOString(),
  };
}
