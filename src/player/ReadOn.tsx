import { useEffect, useState } from "react";
import type { PageArtifact } from "../shared/contracts";
import { COPY } from "./copy";

type ReadOnData = { sourceUrl: string; paragraphs: string[]; credits: string };

export function ReadOn({ storyId, navigate }: { storyId: string; navigate: (to: string) => void }) {
  const [artifact, setArtifact] = useState<PageArtifact | null>(null);
  const [readon, setReadon] = useState<ReadOnData | null>(null);
  const [stats, setStats] = useState<{ linesReadAloud: number; pagesRead: number }>({ linesReadAloud: 0, pagesRead: 0 });
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const manifestRes = await fetch(`/pages/${storyId}/manifest.json`);
        if (!manifestRes.ok) throw new Error("Could not load the story.");
        const manifest = (await manifestRes.json()) as PageArtifact;
        if (cancelled) return;
        setArtifact(manifest);
        let data: ReadOnData | null = null;
        if (manifest.readOn) {
          const readonRes = await fetch(`/pages/${storyId}/readon.json`);
          if (readonRes.ok && (readonRes.headers.get("content-type") || "").includes("json")) data = (await readonRes.json()) as ReadOnData;
          else data = manifest.readOn as ReadOnData;
        }
        if (!cancelled) setReadon(data);
        let opened = { pagesRead: 0 };
        if (data) {
          const openRes = await fetch("/api/readon/open", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ storyId }) });
          opened = openRes.ok ? ((await openRes.json()) as { pagesRead: number }) : { pagesRead: 0 };
        }
        const profRes = await fetch("/api/profile");
        const prof = profRes.ok ? ((await profRes.json()) as { progress?: Array<{ storyId: string; linesRead: number; pagesRead: number }> }) : null;
        const p = prof?.progress?.find((x) => x.storyId === storyId);
        if (!cancelled) setStats({ linesReadAloud: p?.linesRead ?? 0, pagesRead: opened.pagesRead || p?.pagesRead || 0 });
        if (!cancelled) {
          const token = prof?.progress?.length ? undefined : undefined;
          void token;
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [storyId]);

  if (error) return <div className="center-note" data-testid="readon-error"><p>{error}</p><button className="btn primary" onClick={() => navigate("/")}>{COPY.backToPlays}</button></div>;
  if (!artifact) return <div className="center-note" data-testid="readon-loading" role="status">Opening the next part…</div>;
  return (
    <div className="phone-shell readon-page" data-testid="readon">
      <header className="topbar">
        <button className="toplink" onClick={() => navigate(`/read/${storyId}`)}>← {COPY.shelf}</button>
        <div className="brand small-brand">Read on · {artifact.title}</div>
        <span className="top-spacer" />
      </header>
      <main className="readon-main">
        <p className="eyebrow">Read on</p>
        <h1>{artifact.title}</h1>
        {readon ? (
          <>
            <div className="storytext" data-testid="readon-text">
              {readon.paragraphs.map((p, i) => (
                <div key={i}>
                  <p>{p}</p>
                  {readon && (artifact.readOn as { gaps?: Array<{ afterParagraph: number }> } | null)?.gaps?.some((g) => g.afterParagraph === i + 1) && <p className="gap-mark" aria-label="omitted passage">…</p>}
                </div>
              ))}
            </div>
            <div className="readon-stats" data-testid="readon-stats">
              <div className="stat"><b data-testid="lines-read-aloud">{stats.linesReadAloud}</b><span>lines read aloud</span></div>
              <div className="stat"><b data-testid="pages-read">{stats.pagesRead}</b><span>pages read</span></div>
            </div>
            <p className="small">Source: <a href={readon.sourceUrl} target="_blank" rel="noreferrer noopener">{readon.sourceUrl}</a></p>
            <p className="small">{artifact.credits.author} · {artifact.credits.work} · {artifact.credits.licence}</p>
          </>
        ) : <p className="muted">The next part of this story is not bundled yet.</p>}
      </main>
    </div>
  );
}
