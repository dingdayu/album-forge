export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }
  // Each Node process participates in the shared export queue. Jobs are claimed
  // atomically with FOR UPDATE SKIP LOCKED, so this is safe with multiple
  // workers.
  const { startExportWorkerLoop } = await import('@/lib/export/jobs');
  startExportWorkerLoop();
}
