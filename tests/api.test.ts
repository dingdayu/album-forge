import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { GET as liveGet } from '@/app/api/v1/health/live/route';
import { GET as entriesGet } from '@/app/api/v1/filesystem/entries/route';

function request(path: string): NextRequest {
  return new NextRequest(`http://localhost${path}`);
}

describe('API conventions', () => {
  it('answers liveness without dependencies and adds a request id', async () => {
    const response = await liveGet(request('/api/v1/health/live'));
    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toBeTruthy();
    expect(response.headers.get('cache-control')).toBe('no-store');

    const body = await response.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('albumforge');
    expect(body.environment).toBe('test');
  });

  it('preserves an incoming request id', async () => {
    const response = await liveGet(
      new NextRequest('http://localhost/api/v1/health/live', {
        headers: { 'x-request-id': 'test-request-123' },
      }),
    );
    expect(response.headers.get('x-request-id')).toBe('test-request-123');
  });

  it('returns a validation error envelope for invalid query parameters', async () => {
    const response = await entriesGet(request('/api/v1/filesystem/entries?root=photos&limit=0'));

    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error.code).toBe('validation_error');
    expect(body.error.details.issues[0].path).toEqual(['limit']);
    expect(body.error.request_id).toBeTruthy();
  });

  it('returns a not-found envelope for unknown filesystem roots', async () => {
    const response = await entriesGet(request('/api/v1/filesystem/entries?root=unknown'));

    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error.code).toBe('not_found');
  });
});
