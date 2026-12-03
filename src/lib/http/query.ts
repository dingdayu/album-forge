import { z, type ZodType } from 'zod';

/** Parse and validate query-string parameters with Zod. */
export function parseQuery<T>(request: Request, schema: ZodType<T>): T {
  const url = new URL(request.url);
  const params = Object.fromEntries(url.searchParams.entries());
  return schema.parse(params);
}

export const booleanQuery = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

export const queryBoolean = (defaultValue: boolean) => booleanQuery.default(defaultValue);
