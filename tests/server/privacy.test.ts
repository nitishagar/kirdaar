import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { makeEnv } from "../helpers/env";
import { MemoryKV } from "../helpers/database";
import { handleRequest } from "../../src/server/app";
import { FakeSarvamClient } from "../../src/shared/sarvam";
import { purgeRetention } from "../../src/server/page";
import { purgeExpiredProfiles } from "../../src/server/profile";

const root = path.resolve(import.meta.dirname, "../..");
const TTL = 7 * 24 * 60 * 60 * 1000;

class RecordingKV extends MemoryKV {
  ttls: Record<string, number | undefined> = {};
  override async put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void> {
    this.ttls[key] = opts?.expirationTtl;
    await super.put(key, value);
  }
}

describe("privacy and retention", () => {
  it("schema has expires_at where needed and never an audio/photo/blob column", async () => {
    const sql = fs.readdirSync(path.join(root, "migrations")).map((f) => fs.readFileSync(path.join(root, "migrations", f), "utf8")).join("\n");
    for (const table of ["cache_meta", "job", "profile", "ip_day", "quota_hold", "reservation"]) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS ${table}[\\s\\S]*?expires_at`));
    }
    const env = makeEnv();
    for (const table of ["profile", "progress", "recall", "reservation", "quota_hold", "job", "cache_meta"]) {
      const cols = (await env.db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()).results.map((c) => c.name);
      expect(cols.join(","), table).not.toMatch(/blob|audio|photo|image|email|phone|full_name|address/i);
    }
    const resCols = (await env.db.prepare("PRAGMA table_info(reservation)").all<{ name: string }>()).results.map((c) => c.name);
    expect(resCols).not.toContain("result");
  });

  it("KV audio and D1 metadata use a 7-day TTL; no raw photo bytes in the job; purge removes expired rows", async () => {
    const kv = new RecordingKV();
    const env = makeEnv({ kv });
    const nowMsRef = { now: Date.UTC(2026, 11, 25, 6, 0, 0) };
    const call = (url: string, init: RequestInit, client: FakeSarvamClient) =>
      handleRequest(new Request(`https://kirdaar.applair.in${url}`, init), env, undefined, { sarvam: client, now: () => nowMsRef.now });
    const cookieRes = await call("/api/profile", {}, new FakeSarvamClient());
    const cookie = (cookieRes.headers.get("set-cookie") || "").split(";")[0];
    const client = new FakeSarvamClient();
    client.pageText = "दुकानदार ने कहा—“कितना है?” हामिद ने कहा—“तीन पैसे।”";
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 99, 88, 77]);
    const form = new FormData();
    form.set("image", new File([png as unknown as BlobPart], "p.png", { type: "image/png" }));
    form.set("language", "hi-IN");
    const started = await (await call("/api/page/parse", { method: "POST", headers: { cookie }, body: form }, client)).json() as { jobId: string };
    nowMsRef.now += 5100;
    await call(`/api/page/parse/${started.jobId}`, { headers: { cookie } }, client);
    nowMsRef.now += 5100;
    await call(`/api/page/parse/${started.jobId}`, { headers: { cookie } }, client);
    const jobRow = await env.db.prepare("SELECT payload, expires_at, created_at FROM job WHERE id = ?").bind(started.jobId).first<{ payload: string; expires_at: number; created_at: number }>();
    expect(jobRow!.expires_at - jobRow!.created_at).toBe(TTL);
    expect(jobRow!.payload).not.toContain(Buffer.from(png).toString("base64"));
    await call("/api/page/cast", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId: started.jobId }) }, client);
    const line = await call("/api/page/line", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ jobId: started.jobId, index: 0 }) }, client);
    expect(line.status).toBe(200);
    const audioPuts = Object.entries(kv.ttls).filter(([k]) => k.startsWith("audio:"));
    expect(audioPuts.length).toBeGreaterThan(0);
    for (const [, ttl] of audioPuts) expect(ttl).toBe(7 * 24 * 60 * 60);
    const metas = await env.db.prepare("SELECT kind, expires_at, created_at FROM cache_meta").all<{ kind: string; expires_at: number; created_at: number }>();
    expect(metas.results.length).toBeGreaterThan(0);
    for (const m of metas.results) expect(m.expires_at - m.created_at).toBe(TTL);
    // expired rows disappear on lazy purge
    nowMsRef.now += TTL + 1000;
    await purgeRetention(env, nowMsRef.now);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM job").first<{ n: number }>())?.n).toBe(0);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM cache_meta").first<{ n: number }>())?.n).toBe(0);
    // profiles expire after 30 days and are purged lazily
    const prof = await env.db.prepare("SELECT expires_at FROM profile LIMIT 1").first<{ expires_at: number }>();
    expect(prof!.expires_at).toBeGreaterThan(nowMsRef.now);
    await purgeExpiredProfiles(env, prof!.expires_at + 1);
    expect((await env.db.prepare("SELECT COUNT(*) AS n FROM profile").first<{ n: number }>())?.n).toBe(0);
  });

  it("approved privacy sentence appears on privacy page, read-aloud panel and menu; 'never leave' is absent", async () => {
    const { PRIVACY_SENTENCE } = await import("../../src/player/copy");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { InfoPage } = await import("../../src/player/InfoPage");
    const { YourTurn } = await import("../../src/player/YourTurn");
    const { Menu } = await import("../../src/player/Menu");
    const fixture = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/pages/idgah/manifest.json"), "utf8"));
    const { createElement } = await import("react");
    const decode = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
    const privacy = decode(renderToStaticMarkup(createElement(InfoPage, { kind: "privacy", navigate: () => undefined })));
    const turn = decode(renderToStaticMarkup(createElement(YourTurn, { busy: false, checking: false, recording: false, feedback: "", onReadAloud: () => undefined, onHearFirst: () => undefined, onTapContinue: () => undefined })));
    const menu = decode(renderToStaticMarkup(createElement(Menu, { open: true, onClose: () => undefined, artifact: fixture, level: "whole-page", onLevel: () => undefined, meaning: true, onMeaning: () => undefined, onRecall: () => undefined, onNavigate: () => undefined })));
    for (const markup of [privacy, turn, menu]) {
      expect(markup).toContain(PRIVACY_SENTENCE);
      expect(markup).not.toMatch(/never leave/i);
    }
  });
});
