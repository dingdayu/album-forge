import 'server-only';

import { eq } from 'drizzle-orm';

import { db } from '@/lib/db/client';
import { appSettings, type JsonObject } from '@/lib/db/schema';

/** Durable key/value settings; values are JSON objects. */
export async function getSetting(key: string): Promise<JsonObject | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return row?.value ?? null;
}

export async function putSetting(key: string, value: JsonObject): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value, updatedAt: new Date() },
    });
}

export async function deleteSetting(key: string): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, key));
}
