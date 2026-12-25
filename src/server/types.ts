export type D1Meta = { changes: number };
export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta: D1Meta }>;
};
export type D1Database = {
  prepare(sql: string): D1Statement;
  batch<T = unknown>(statements: D1Statement[]): Promise<T[]>;
};
export type KeyValue = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string | ArrayBuffer, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
};
export type AssetsBinding = { fetch(request: Request): Promise<Response> };

export type Env = {
  DB: D1Database;
  AUDIO_CACHE?: KeyValue;
  ASSETS: AssetsBinding;
  PUBLIC_ACCESS?: string;
  SITE_USER?: string;
  SITE_PASSWORD?: string;
  SARVAM_API_KEY?: string;
  FAKE_SARVAM?: string;
  DAILY_CAP_PAISE?: string;
  TOTAL_CAP_PAISE?: string;
  VISITOR_CAP_PAISE?: string;
  BUILD_VERSION?: string;
  IP_HASH_SALT?: string;
};

/** Runs work after the reply when the platform allows it, otherwise right away. */
export type Later = (work: () => Promise<unknown>) => Promise<void>;
export type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

export const ROBOTS_NOINDEX = "noindex, nofollow";

export function isPublicSite(env: Env): boolean {
  return env.PUBLIC_ACCESS === "on";
}
