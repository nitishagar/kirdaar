import { useEffect, useMemo, useRef, useState } from "react";
import type { PageArtifact } from "../shared/contracts";
import { COPY } from "./copy";
import { PuppetFigure, figuresForSpeakers } from "./Puppets";

export type PerformanceProps = {
  artifact: PageArtifact;
  recordings: Map<number, Blob>;
  linesReadAloud: number;
  onRestart: () => void;
  onReadOn: () => void;
  onShelf: () => void;
};

export function Performance({ artifact, recordings, linesReadAloud, onRestart, onReadOn, onShelf }: PerformanceProps) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [activeWord, setActiveWord] = useState(-1);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlsRef = useRef<string[]>([]);
  const segment = artifact.segments[index];
  const figures = useMemo(() => figuresForSpeakers(Array.from(new Set(artifact.segments.map((s) => s.speaker))), artifact.readerRole), [artifact]);
  const isReader = segment?.isReader || segment?.speaker === artifact.readerRole;
  const clip = isReader ? recordings.get(segment?.id ?? -1) : null;

  useEffect(() => () => { for (const url of urlsRef.current) URL.revokeObjectURL(url); }, []);

  useEffect(() => {
    if (!segment) return;
    const audio = audioRef.current;
    if (!audio) return;
    // Replay: reader lines use the tab-only recording when present, otherwise cast audio.
    let src = segment.audio;
    if (isReader && clip) {
      const url = URL.createObjectURL(clip);
      urlsRef.current.push(url);
      src = url;
    }
    audio.src = src;
    audio.currentTime = 0;
    setActiveWord(-1);
    if (playing) audio.play().catch(() => setPlaying(false));
  }, [index, segment, isReader, clip, playing]);


  function onEnded() {
    setPlaying(false);
    if (index + 1 < artifact.segments.length) {
      setIndex(index + 1);
      setPlaying(true);
    }
  }

  const words = segment?.words ?? [];
  const activeWordSpan = activeWord >= 0 ? words[activeWord] : null;
  const title = activeWordSpan ? `${segment?.speaker ?? ""}: ${segment?.text ?? ""}` : segment?.text ?? "";

  return (
    <div className="performance-shell" data-testid="performance" data-playing={playing ? "true" : "false"}>
      <header className="topbar">
        <button className="toplink" onClick={onShelf}>← {COPY.shelf}</button>
        <div className="brand">{COPY.performanceTitle}</div>
        <span className="top-spacer" />
      </header>
      <div className="perf-banner" data-testid="perf-banner">✦ Curtain up ✦</div>
      <section className="stage performance-stage" aria-label="Your performance">
        <div className="puppets" data-testid="puppets">
          {figures.map((f) => (
            <div key={f.speaker} className={`puppet${segment?.speaker === f.speaker ? " speaking" : ""}${f.isReader ? " lead-light" : ""}`} data-speaker={f.speaker}>
              {f.isReader && <span className="you-badge">You</span>}
              <span className="name">{f.label}</span>
              <PuppetFigure figure={f.figure} lit={segment?.speaker === f.speaker} busy={false} />
            </div>
          ))}
        </div>
        <div className="lines performance-lines">
          <p className="line active" data-testid="perf-line">
            <span className="speaker-tag">{segment?.speaker}{isReader ? " · your voice" : ""}</span>
            <span className="line-text">{title}</span>
          </p>
        </div>
        <div className="applause" data-testid="applause">
          <strong>{COPY.applause}</strong>
          <span>{linesReadAloud} line{linesReadAloud === 1 ? "" : "s"} read aloud · gone when this tab closes</span>
        </div>
      </section>
      <div className="perf-actions">
        <button className="btn primary" data-testid="perf-replay" onClick={() => { setIndex(0); onRestart(); }}>{COPY.readAgain}</button>
        <button className="btn ghost" data-testid="perf-readon" onClick={onReadOn}>{COPY.readOn} →</button>
      </div>
      <audio ref={audioRef} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={onEnded}
        onTimeUpdate={(e) => {
          if (!segment || !words.length) { setActiveWord(segment ? 0 : -1); return; }
          const ms = e.currentTarget.currentTime * 1000;
          const idx = words.findIndex((w, i) => ms >= w.startMs && ms < (words[i + 1]?.startMs ?? segment.durationMs + 1));
          setActiveWord(idx >= 0 ? idx : ms >= segment.durationMs ? words.length - 1 : -1);
        }}
      />
      <button className="btn ghost small" onClick={onShelf} data-testid="perf-shelf">{COPY.backToPlays}</button>
    </div>
  );
}
