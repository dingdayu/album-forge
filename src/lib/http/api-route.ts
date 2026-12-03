import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';
import { ZodError } from 'zod';

import { env } from '@/lib/config/env';
import { AppError, errorMessage, sanitizeErrorMessage } from '@/lib/errors';
import { logger } from '@/lib/logger';

type RouteHandler<P extends Record<string, string> = Record<string, string>> = (
  request: NextRequest,
  context: { requestId: string; params: P },
) => Promise<unknown> | unknown;

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Uniform wrapper for every API route:
 * - request correlation id (incoming or generated)
 * - one access log line with latency
 * - `{ error: { code, message, details, request_id } }` for every failure
 * - JSON success responses (or pass through a Response, e.g. 503 readiness)
 */
export function apiRoute<P extends Record<string, string> = Record<string, string>>(
  handler: RouteHandler<P>,
) {
  return async (
    request: NextRequest,
    routeContext?: { params?: Promise<P> },
  ): Promise<NextResponse> => {
    const requestId = request.headers.get('x-request-id')?.slice(0, 128) || crypto.randomUUID();
    const params = routeContext?.params ? await routeContext.params : ({} as P);
    const started = performance.now();
    let status = 500;

    try {
      const result = await handler(request, { requestId, params });
      const response =
        result instanceof Response ? result : NextResponse.json(result, { headers: NO_STORE });
      status = response.status;
      response.headers.set('X-Request-ID', requestId);
      if (!response.headers.has('Cache-Control')) {
        response.headers.set('Cache-Control', 'no-store');
      }
      return response as NextResponse;
    } catch (error) {
      const response = toErrorResponse(error, requestId);
      status = response.status;
      return response;
    } finally {
      logger.info(
        {
          requestId,
          method: request.method,
          path: request.nextUrl.pathname,
          status,
          durationMs: Math.round((performance.now() - started) * 100) / 100,
        },
        'request.completed',
      );
    }
  };
}

function toErrorResponse(error: unknown, requestId: string): NextResponse {
  if (error instanceof AppError) {
    return jsonError(error.statusCode, error.code, error.message, error.details, requestId);
  }

  if (error instanceof ZodError) {
    return jsonError(
      422,
      'validation_error',
      'request validation failed',
      {
        issues: error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
          code: issue.code,
        })),
      },
      requestId,
    );
  }

  logger.error(
    {
      requestId,
      error:
        env.environment === 'production'
          ? {
              name: error instanceof Error ? error.name : 'UnknownError',
              message: errorMessage(error),
            }
          : {
              name: error instanceof Error ? error.name : 'UnknownError',
              message: errorMessage(error),
              stack: error instanceof Error ? error.stack : undefined,
            },
    },
    'request.failed',
  );

  return jsonError(500, 'internal_error', 'an unexpected error occurred', {}, requestId);
}

function jsonError(
  statusCode: number,
  code: string,
  message: string,
  details: Record<string, unknown>,
  requestId: string,
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message: sanitizeErrorMessage(message),
        details,
        request_id: requestId,
      },
    },
    { status: statusCode, headers: { ...NO_STORE, 'X-Request-ID': requestId } },
  );
}
