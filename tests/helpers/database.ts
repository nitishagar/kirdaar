import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type { D1Database, D1Statement } from "../../src/server/types";

function normalise(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

class Statement implements D1Statement {
  constructor(private db: DatabaseSync, private sql: string, private args: unknown[] = []) {}
  bind(...args: unknown[]): D1Statement {
    return new Statement(this.db, this.sql, args.map(normalise));
  }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...(this.args as never[])) as T | undefined) ?? null;
  }
  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
    return { results: (this.db.prepare(this.sql).all(...(this.args as never[])) as T[]) ?? [] };
  }
  async run(): Promise<{ success: boolean; meta: { changes: number } }> {
    const info = this.db.prepare(this.sql).run(...(this.args as never[]));
    return { success: true, meta: { changes: Number(info.changes ?? 0) } };
  }
}

export class SqliteD1 implements D1Database {
  db: DatabaseSync;
  constructor() {
    this.db = new DatabaseSync(":memory:");
    const dir = path.resolve(import.meta.dirname, "../../migrations");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      this.db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
    }
  }
  prepare(sql: string): D1Statement { return new Statement(this.db, sql); }
  async batch<T = unknown>(statements: D1Statement[]): Promise<T[]> {
    const results: T[] = [];
    for (const stmt of statements) results.push((await stmt.run()) as unknown as T);
    return results;
  }
  close(): void { this.db.close(); }
}

export class MemoryKV {
  data = new Map<string, string>();
  async get(key: string): Promise<string | null> { return this.data.get(key) ?? null; }
  async put(key: string, value: string): Promise<void> { this.data.set(key, String(value)); }
  async delete(key: string): Promise<void> { this.data.delete(key); }
}
