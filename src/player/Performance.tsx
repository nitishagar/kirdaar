import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageArtifact } from "../shared/contracts";
import { sceneToWav, type SceneFile } from "../reading/mixdown";
import { COPY } from "./copy";
import { PuppetFigure, figuresForSpeakers } from "./Puppets";
import { PUPPET_META } from "./puppetMeta";
import type { CSSProperties } from "react";

export type PerformanceProps = {
  artifact: PageArtifact;
  recordings: Map<number, Blob>;
  linesReadAloud: number;
  midway: boolean;
  onBack: () => void;
  onReadOn: () => void;
  onShelf: () => void;
};

export function Performance({ artifact, recordings, linesReadAloud, midway, onBack, onReadOn, onShelf }: PerformanceProps) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [ended, setEnded] = useState(false);
  const [activeWord, setActiveWord] = useState(-1);
  const [saveNote, setSaveNote] = useState("");
  const [preparing, setPreparing] = useState(false);
  const sceneFileRef = useRef<SceneFile | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlsRef = useRef<Map<number, string>>(new Map());
  const total = artifact.segments.length;
  const segment = artifact.segments[index];
  const isReader = !!(segment && artifact.mode === "play" && (segment.isReader || segment.speaker === artifact.readerRole));
  const clip = isReader && segment ? recordings.get(segment.id) : undefined;
  const figures = useMemo(
    () => artifact.mode === "play" ? figuresForSpeakers(Array.from(new Set(artifact.segments.map((s) => s.speaker))), artifact.readerRole, artifact.kinds) : [],
    [artifact],
  );

  const srcFor = useCallback((segIndex: number): string => {
    const seg = artifact.segments[segIndex];
    const rec = seg && artifact.mode === "play" && (seg.isReader || seg.speaker === artifact.readerRole) ? recordings.get(seg.id) : undefined;
    if (rec) {
      let url = urlsRef.current.get(seg.id);
      if (!url) {
        url = URL.createObjectURL(rec);
        urlsRef.current.set(seg.id, url);
      }
      return url;
    }
    return seg?.audio ?? "";
  }, [artifact, recordings]);

  useEffect(() => () => {
    for (const url of urlsRef.current.values()) URL.revokeObjectURL(url);
    urlsRef.current.clear();
  }, []);

  const startPlayback = useCallback(async (fromIndex: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      await audio.play();
      setPlaying(true);
      setBlocked(false);
    } catch {
      setPlaying(false);
      setBlocked(true);
    }
    void fromIndex;
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.src = srcFor(index);
    setActiveWord(-1);
    if (!ended) void startPlayback(index);
  }, [index]);

  function onEnded() {
    setPlaying(false);
    setActiveWord(-1);
    if (index + 1 < total) {
      setIndex(index + 1);
      setActiveWord(-1);
    } else {
      setEnded(true);
    }
  }

  function restart() {
    const audio = audioRef.current;
    if (!audio) return;
    setEnded(false);
    setBlocked(false);
    setIndex(0);
    audio.src = srcFor(0);
    void startPlayback(0);
  }

  const fileName = `kirdaar-${artifact.storyId}-my-play.wav`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [new File([], fileName, { type: "audio/wav" })] });

  async function sceneFile(): Promise<SceneFile> {
    sceneFileRef.current ??= await sceneToWav(artifact.segments.map((s) => ({ own: recordings.get(s.id), castUrl: s.audio })));
    return sceneFileRef.current;
  }

  async function keep(how: "save" | "share") {
    if (preparing) return;
    setPreparing(true);
    setSaveNote(COPY.savePreparing);
    try {
      const { wav, missedOwnLines } = await sceneFile();
      if (how === "share") {
        try {
          await navigator.share({ files: [new File([wav], fileName, { type: "audio/wav" })], title: `${artifact.title} · Kirdaar` });
          setSaveNote("");
        } catch (e) {
          // Making the file can outlast the tap that allowed sharing; the second tap is instant.
          setSaveNote((e as Error).name === "NotAllowedError" ? COPY.saveShareReady : "");
        }
        return;
      }
      const url = URL.createObjectURL(wav);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      setSaveNote(missedOwnLines ? COPY.saveMissed : COPY.saveDone);
    } catch {
      setSaveNote(COPY.saveFailed);
    } finally {
      setPreparing(false);
    }
  }

  const words = segment?.words ?? [];
  const activeWordSpan = activeWord >= 0 ? words[activeWord] : null;
  const displayText = !words.length || !activeWordSpan
    ? segment?.text ?? ""
    : segment.text;

  return (
    <div className={`performance-shell${ended ? " ended" : ""}`} data-testid="performance" data-playing={playing ? "true" : "false"} data-current-index={index} data-last-index={total - 1} data-recorded-voice={isReader && clip ? "true" : "false"} data-ended={ended ? "true" : "false"} data-lines-read-aloud={linesReadAloud} data-has-recordings={recordings.size > 0 ? "true" : "false"} data-lang={artifact.langCode}>
      <header className="topbar">
        <button className="toplink" onClick={onShelf}>← {COPY.shelf}</button>
        <div className="brand">{COPY.performanceTitle}</div>
        <span className="top-spacer" />
      </header>
      <div className="perf-banner" data-testid="perf-banner"><span>✦ Curtain up ✦</span></div>
      <section className="stage performance-stage" aria-label="Your performance">
        <div className="stage-curtain-top" aria-hidden="true" />
        <div className="puppets" data-testid="puppets">
          {figures.map((f) => {
            const meta = PUPPET_META[f.figure] ?? { headTop: 0.3, feet: 0.975, headX: 0.5 };
            return (
              <div key={f.speaker} className={`puppet${segment?.speaker === f.speaker ? " speaking" : ""}${f.isReader ? " lead-light" : ""}`} data-speaker={f.speaker}
                style={{ "--head-top": `${meta.headTop * 100}%`, "--feet-top": `${meta.feet * 100}%`, "--head-x": `${meta.headX * 100}%` } as CSSProperties}>
                {f.isReader && <span className="you-badge">You</span>}
                <PuppetFigure figure={f.figure} lit={segment?.speaker === f.speaker} busy={playing && segment?.speaker === f.speaker} />
                <span className="name">{f.label}</span>
              </div>
            );
          })}
        </div>
        <div className="lines performance-lines">
          <p className="line active" data-testid="perf-line">
            <span className="speaker-tag">
              {segment?.speaker}{isReader ? (clip ? " · YOUR RECORDED VOICE" : " · cast voice") : ""}
            </span>
            <span className="line-text">{displayText}</span>
          </p>
          <p className="perf-progress" data-testid="perf-progress">Line {Math.min(total, index + 1)} of {total}{playing ? " · playing" : ended ? " · finished" : ""}</p>
          {recordings.size === 0 && (
            <p className="perf-note" data-testid="perf-no-recordings">You did not record your lines this time, so the cast voice plays them.</p>
          )}
          {ended && (
            <div className="applause" data-testid="applause">
              <strong>{COPY.applause}</strong>
              <span data-testid="applause-count">{linesReadAloud} line{linesReadAloud === 1 ? "" : "s"} read aloud</span>
              <span className="applause-note">{recordings.size > 0 ? COPY.keepNote : "gone when this tab closes"}</span>
            </div>
          )}
        </div>
      </section>
      {blocked && !playing && !ended && (
        <div className="perf-blocked" data-testid="perf-blocked">
          <button className="btn primary" data-testid="perf-play" onClick={() => void startPlayback(index)}>▶ Play the scene</button>
        </div>
      )}

      <div className="perf-actions">
        <button className="btn primary" data-testid="perf-replay" onClick={restart}>{COPY.watchAgain}</button>
        {recordings.size > 0 && (
          <button className="btn ghost" data-testid="perf-save" onClick={() => void keep("save")} disabled={preparing}>{COPY.saveMine}</button>
        )}
        {recordings.size > 0 && canShare && (
          <button className="btn ghost" data-testid="perf-share" onClick={() => void keep("share")} disabled={preparing}>{COPY.shareMine}</button>
        )}
        <button className="btn ghost" data-testid="perf-back" onClick={onBack}>{midway ? COPY.backToScene : COPY.actAgain}</button>
        <button className="btn ghost" data-testid="perf-readon" onClick={onReadOn}>{COPY.readOn} →</button>
      </div>
      {saveNote && <p className="feedback perf-save-note" role="status" data-testid="perf-save-note">{saveNote}</p>}
      <audio
        ref={audioRef}
        preload="auto"
        data-testid="perf-audio"
        onPlay={() => { setPlaying(true); setBlocked(false); }}
        onPause={() => setPlaying(false)}
        onEnded={onEnded}
        onTimeUpdate={(e) => {
          if (!segment || !words.length) { setActiveWord(segment ? 0 : -1); return; }
          const ms = e.currentTarget.currentTime * 1000;
          const idx = words.findIndex((w, i) => ms >= w.startMs && ms < (words[i + 1]?.startMs ?? segment.durationMs + 1));
          setActiveWord(idx >= 0 ? idx : ms >= segment.durationMs ? words.length - 1 : -1);
        }}
      />
    </div>
  );
}
