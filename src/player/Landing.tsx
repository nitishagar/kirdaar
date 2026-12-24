import { useEffect, useState } from "react";
import type { PageArtifact } from "../shared/contracts";
import { COPY, PROVIDER_LINE } from "./copy";
import { PuppetFigure } from "./Puppets";

type IndexEntry = { id: string; title: string; titleEn: string; language: string; author: string; blurb: string };
type DueItem = { id: string; storyId?: string; askedBy?: string; question: string };

export function Landing({ navigate }: { navigate: (to: string) => void }) {
  const [index, setIndex] = useState<IndexEntry[]>([]);
  const [due, setDue] = useState<DueItem[]>([]);
  const [first, setFirst] = useState<PageArtifact | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/pages/index.json").then((r) => (r.ok ? r.json() : [])).then((list: IndexEntry[]) => {
      if (cancelled) return;
      setIndex(list);
      if (list[0]) fetch(`/pages/${list[0].id}/manifest.json`).then((r) => (r.ok ? r.json() : null)).then((m: PageArtifact | null) => { if (!cancelled) setFirst(m); }).catch(() => undefined);
    }).catch(() => undefined);
    fetch("/api/due").then((r) => (r.ok ? r.json() : { items: [] })).then((d: { items: DueItem[] }) => { if (!cancelled) setDue(d.items ?? []); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const hero = index[0];
  const more = index.slice(1);

  return (
    <div className="phone-shell landing" data-testid="landing">
      <header className="topbar landing-top">
        <div className="brand" data-testid="app-title">{COPY.appTitle}</div>
        <button className="icon-btn" onClick={() => navigate("/privacy")} aria-label="Privacy">i</button>
      </header>
      <main className="landing-main">
        {due.length > 0 && (
          <section className="due-card" data-testid="due-card">
            <div>
              <p className="eyebrow">A question from yesterday</p>
              <strong>{due[0].askedBy ? `${due[0].askedBy} asks:` : "A character asks:"} {due[0].question}</strong>
            </div>
            <button className="btn primary small" data-testid="due-answer" onClick={() => navigate(`/read/${due[0].storyId ?? hero?.id ?? "idgah"}?recall=1`)}>Answer</button>
          </section>
        )}
        {hero && (
          <section className="hero" data-testid="hero">
            <div className="hero-copy">
              <p className="eyebrow">Tonight&rsquo;s play</p>
              <p className="lang">{hero.language} · {hero.author}</p>
              <h1>{hero.title}</h1>
              <p className="hero-blurb">{hero.blurb}</p>
              <div className="cta">
                <button className="btn primary" data-testid={`story-${hero.id}`} onClick={() => navigate(`/read/${hero.id}`)}>▶ {COPY.enterPlay}</button>
                <span className="tiny">No sign-up. No mic needed to start.</span>
              </div>
            </div>
            <div className="hero-art" data-testid="hero-art" aria-hidden="true">
              <PuppetFigure figure="hamid" lit={false} busy={false} />
            </div>
          </section>
        )}
        {more.length > 0 && (
          <section className="more-plays">
            <div className="section-head"><h2>{COPY.morePlays}</h2><span className="small">{more.length} more</span></div>
            <div className="more-grid">
              {more.map((story) => (
                <button key={story.id} className="story-card" data-testid={`story-card-${story.id}`} onClick={() => navigate(`/read/${story.id}`)}>
                  <span className="minititle">{story.title}</span>
                  <span className="small">{story.language} · {story.author}</span>
                  <span className="small muted">{story.blurb}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="own-page-card" data-testid="own-page-card">
          <h3>{COPY.ownPageTitle}</h3>
          <p className="small">{COPY.ownPageBlurb}</p>
          <button className="btn ghost small block" data-testid="own-page-open" onClick={() => navigate("/upload")}>📷 {COPY.ownPageButton}</button>
        </section>
        <section className="how-strip">
          <p className="eyebrow">A play you step into</p>
          <h3>{COPY.tagline}</h3>
          <p className="small">Three public-domain scenes, each with its own cast. Your lines wait for you — nothing voices them before your turn. Read aloud and the play follows. When the scene ends, hear it back with your own voice in it.</p>
          <ol className="how-list">
            <li><strong>Enter</strong><span>One tap and the play is speaking.</span></li>
            <li><strong>Read your line</strong><span>Words light up with the voice. Turning the page is a tap away, never forced.</span></li>
            <li><strong>Hear it back</strong><span>The curtain falls, then the scene plays again with your recorded lines in the cast.</span></li>
            <li><strong>Tomorrow</strong><span>A character asks you what happened, in their own voice.</span></li>
          </ol>
        </section>
        {first && (
          <section className="readon-teaser">
            <p className="small">Each scene opens the next part of the story as text, with your own numbers: lines read aloud, pages read.</p>
          </section>
        )}
      </main>
      <footer className="site-foot">
        <button className="link-btn" onClick={() => navigate("/credits")}>{COPY.credits}</button>
        <button className="link-btn" onClick={() => navigate("/privacy")}>{COPY.privacy}</button>
        <button className="link-btn" onClick={() => navigate("/how-it-works")}>{COPY.howItWorks}</button>
        <p className="provider-line">{PROVIDER_LINE}</p>
        <p className="fine-print">When you read aloud, that line is sent to Sarvam to check the words. We don&rsquo;t keep it. The recording for your performance stays in this tab. A page photo is read once; its text and voices are kept for up to 7 days. No accounts, no ads, no tracking.</p>
      </footer>
    </div>
  );
}
