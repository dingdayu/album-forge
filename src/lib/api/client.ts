import type { ApiErrorEnvelope } from '@/lib/api-types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  readonly requestId: string | null;

  constructor(
    message: string,
    options: {
      status: number;
      code: string;
      details?: Record<string, unknown>;
      requestId?: string | null;
    },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details ?? {};
    this.requestId = options.requestId ?? null;
  }
}

const DEFAULT_TIMEOUT_MS = 60_000;

export interface RequestOptions {
  signal?: AbortSignal;
  allowStatus?: number[];
}

function signalFor(callerSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
  return callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }
  const error = (value as { error?: unknown }).error;
  return typeof error === 'object' && error !== null && 'message' in error;
}

async function parseResponse<T>(response: Response, options: RequestOptions): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const body: unknown = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok && !(options.allowStatus ?? []).includes(response.status)) {
    const envelope = isErrorEnvelope(body) ? body.error : null;
    throw new ApiError(envelope?.message ?? `Request failed with status ${response.status}`, {
      status: response.status,
      code: envelope?.code ?? 'http_error',
      details: envelope?.details,
      requestId: envelope?.request_id,
    });
  }

  return body as T;
}

async function execute<T>(
  path: string,
  init: RequestInit,
  options: RequestOptions = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      signal: signalFor(options.signal),
      cache: 'no-store',
    });
  } catch (error) {
    throw new ApiError(
      error instanceof Error && error.name === 'TimeoutError'
        ? 'The AlbumForge API did not respond in time'
        : 'Unable to reach the AlbumForge API',
      { status: 0, code: 'network_error' },
    );
  }
  return parseResponse<T>(response, options);
}

export function apiGet<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return execute<T>(path, { method: 'GET' }, options);
}

export function apiPostJson<T>(
  path: string,
  body: unknown,
  options: RequestOptions = {},
): Promise<T> {
  return execute<T>(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    options,
  );
}

export function apiPutJson<T>(
  path: string,
  body: unknown,
  options: RequestOptions = {},
): Promise<T> {
  return execute<T>(
    path,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    options,
  );
}

export function apiPatchJson<T>(
  path: string,
  body: unknown,
  options: RequestOptions = {},
): Promise<T> {
  return execute<T>(
    path,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    options,
  );
}

export function apiDelete<T = null>(path: string, options: RequestOptions = {}): Promise<T> {
  return execute<T>(path, { method: 'DELETE' }, options);
}

export function apiUpload<T>(
  path: string,
  formData: FormData,
  options: RequestOptions = {},
): Promise<T> {
  return execute<T>(path, { method: 'POST', body: formData }, options);
}
