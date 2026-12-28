// Upper-bound price table in paise, from the rates recorded in the plan/research.
export type BillableOp = "vision" | "cast" | "tts" | "stt" | "dictate" | "translate" | "chat" | "decide";

export function upperBoundPaise(op: BillableOp, size: { chars?: number; seconds?: number; pages?: number } = {}): number {
  switch (op) {
    case "vision": return 50 * Math.max(1, Math.floor(size.pages ?? 1));
    case "cast": return 30; // 105B: generous input+output bound for one quote-label call
    case "tts": return Math.max(1, Math.ceil(((size.chars ?? 1) / 1000) * 200));
    case "translate": return Math.max(1, Math.ceil(((size.chars ?? 1) / 1000) * 200));
    case "stt": return Math.max(1, Math.ceil(((size.seconds ?? 1) / 60) * 49));
    case "dictate": return Math.max(1, Math.ceil(((size.seconds ?? 1) / 60) * 50));
    case "chat": return 40;
    case "decide": return 1; // Prism: ₹4 per million input tokens, a few hundred tokens a question
  }
}

const IST_OFFSET_MS = 330 * 60 * 1000;

export function istDayKey(epochMs: number): string {
  return new Date(epochMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function capsFrom(env: { DAILY_CAP_PAISE?: string; TOTAL_CAP_PAISE?: string; VISITOR_CAP_PAISE?: string }) {
  const read = (raw: string | undefined, fallback: number) => {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
  };
  return {
    daily: read(env.DAILY_CAP_PAISE, 6000),
    total: read(env.TOTAL_CAP_PAISE, 50000),
    visitor: read(env.VISITOR_CAP_PAISE, 1500),
  };
}

export type BudgetScope = { name: string; capPaise: number };

export function reservationScopes(
  env: Parameters<typeof capsFrom>[0],
  visitorId: string | null,
  nowMs: number,
): BudgetScope[] {
  const caps = capsFrom(env);
  const day = istDayKey(nowMs);
  const scopes: BudgetScope[] = [
    { name: `day:${day}`, capPaise: caps.daily },
    { name: "all-time", capPaise: caps.total },
  ];
  if (visitorId) scopes.push({ name: `visitor:${visitorId}:${day}`, capPaise: caps.visitor });
  return scopes;
}
