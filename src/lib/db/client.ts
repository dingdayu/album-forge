import 'server-only';

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import { env } from '@/lib/config/env';

/**
 * One connection pool per process. In development Next.js hot-reloads modules,
 * so the pool is cached on globalThis to avoid leaking connections.
 */
const globalForDb = globalThis as unknown as { albumforgePool?: Pool };

export const pool =
  globalForDb.albumforgePool ??
  new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,
    idleTimeoutMillis: 30_000,
  });

if (env.NODE_ENV !== 'production') {
  globalForDb.albumforgePool = pool;
}

export const db = drizzle(pool);
