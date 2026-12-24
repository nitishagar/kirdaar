import type { Env } from "../../src/server/types";
import { MemoryKV, SqliteD1 } from "./database";

export function makeEnv(overrides: Partial<Env> & { db?: SqliteD1; kv?: MemoryKV } = {}): Env & { db: SqliteD1; kv: MemoryKV } {
  const db = overrides.db ?? new SqliteD1();
  const kv = overrides.kv ?? new MemoryKV();
  return {
    DB: db,
    AUDIO_CACHE: kv,
    ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
    PUBLIC_ACCESS: "on",
    SITE_USER: "kirdaar",
    SITE_PASSWORD: "testpass",
    FAKE_SARVAM: "on",
    DAILY_CAP_PAISE: "6000",
    TOTAL_CAP_PAISE: "50000",
    VISITOR_CAP_PAISE: "1500",
    BUILD_VERSION: "test-sha",
    IP_HASH_SALT: "test-salt",
    db,
    kv,
    ...overrides,
  };
}
