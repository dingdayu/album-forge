import 'server-only';

import { runVideoAnalysis } from './analyze';
import { updateVideoAnalysis } from './repository';

const controllers = new Map<string, AbortController>();
const running = new Map<string, Promise<void>>();

export function isVideoAnalysisActive(id: string): boolean {
  return controllers.has(id);
}

/**
 * Reset a video to the queued state before a worker starts. The DB row is the
 * durable state, so a restart leaves a queued/running row that can be retried.
 */
export async function queueVideoAnalysis(id: string): Promise<void> {
  await updateVideoAnalysis(id, {
    analysisStatus: 'queued',
    analysisStage: 'queued',
    analysisProgress: 0,
    analysisError: null,
    analysisResult: null,
    analyzedAt: null,
  });
}

/**
 * Run one analysis and resolve when it reaches a terminal state. Cancellation
 * resolves normally because `runVideoAnalysis` persists `cancelled`.
 *
 * If the same video is already running, callers await the existing job instead
 * of starting a duplicate. The optional signal lets a batch cancel the current
 * item without knowing its controller.
 */
export async function analyzeVideoAndWait(id: string, signal?: AbortSignal): Promise<void> {
  const existing = running.get(id);
  if (existing) {
    await existing;
    return;
  }

  const controller = new AbortController();
  controllers.set(id, controller);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', forwardAbort, { once: true });
    }
  }

  const task = runVideoAnalysis(id, controller.signal).finally(() => {
    signal?.removeEventListener('abort', forwardAbort);
    controllers.delete(id);
    running.delete(id);
  });
  running.set(id, task);
  await task;
}

export function startVideoAnalysis(id: string): boolean {
  if (controllers.has(id)) {
    return false;
  }
  void analyzeVideoAndWait(id).catch(() => undefined);
  return true;
}

export function cancelVideoAnalysis(id: string): boolean {
  const controller = controllers.get(id);
  if (!controller) {
    return false;
  }
  controller.abort();
  return true;
}
