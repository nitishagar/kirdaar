import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PageArtifact, StorySegment } from "../shared/contracts";
import { activeWordAt, timelineIndex } from "../shared/timings";
import { evaluateAttempt, linesForLevel, READER_LEVELS, type ReaderLevel } from "../reading/follow";
import { dropStoryClips, loadClip, saveClip } from "../reading/media";
import { recordUtterance, hasMicrophone, type LiveRecorder } from "../reading/mic";
import { COPY } from "./copy";
import { fetchManifest } from "./loadStory";
import { Menu } from "./Menu";
import { PuppetFigure, figuresForSpeakers } from "./Puppets";
import { PUPPET_META } from "./puppetMeta";
import { StoryLines } from "./Reader";
import { KeptLines } from "./KeptLines";
import { YourTurn } from "./YourTurn";
import { Performance } from "./Performance";
import { RecallModal } from "./RecallModal";

async function loadArtifact(storyId: string): Promise<PageArtifact> {
  if (storyId === "live") {
    const raw = sessionStorage.getItem("kirdaar-live-artifact");
    if (raw) return JSON.parse(raw) as PageArtifact;
  }
  const url = storyId === "fixture" ? "/fixture/idgah/manifest.json" : `/pages/${encodeURIComponent(storyId)}/manifest.json`;
  return fetchManifest(url, storyId === "live" ? COPY.ownPageGone : undefined);
}

function isReaderLine(artifact: PageArtifact, segment: { isReader?: boolean; speaker: string } | undefined): boolean {
  return artifact.mode === "play" && Boolean(segment && (segment.isReader || segment.speaker === artifact.readerRole));
}

function defaultMeaningVisible(langCode: string): boolean {
  const prefix = langCode.split("-")[0]?.toLowerCase() ?? "";
  if (typeof navigator === "undefined" || !navigator.languages?.length) return true;
  return !navigator.languages.some((l) => l.toLowerCase().startsWith(prefix));
}

export function Stage({ storyId, navigate }: { storyId: string; navigate: (to: string) => void }) {
  const [artifact, setArtifact] = useState<PageArtifact | null>(null);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(0);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playIntent, setPlayIntent] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [activeWord, setActiveWord] = useState(-1);
  const [showMeaning, setShowMeaning] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [level, setLevel] = useState<ReaderLevel>("whole-page");
  const [awaitingTurn, setAwaitingTurn] = useState(false);
  const [helpMode, setHelpMode] = useState(false);
  const [recording, setRecording] = useState(false);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [heard, setHeard] = useState<{ tokens: string[]; matched: Set<number> } | null>(null);
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [showRecall, setShowRecall] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("recall") === "1");
  const [performance, setPerformance] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recorderRef = useRef<LiveRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const micRequestRef = useRef(0);
  const [openingMic, setOpeningMic] = useState(false);
  const mineRef = useRef<HTMLAudioElement | null>(null);
  const mineUrlRef = useRef("");
  const [hearingMine, setHearingMine] = useState(false);
  const [lastRecorded, setLastRecorded] = useState<number | null>(null);
  // What the play was doing when the reader stopped it to hear their own line.
  const afterMineRef = useRef<"advance" | "play" | null>(null);

  useEffect(() => {
    let cancelled = false;
    setArtifact(null); setError("");
    loadArtifact(storyId).then((a) => {
      if (cancelled) return;
      setArtifact(a);
      setShowMeaning(defaultMeaningVisible(a.langCode));
      setCurrent(0);
      setStarted(false); setPlaying(false); setPlayIntent(false); setStalled(false); setLoadError(false); setAwaitingTurn(false);
      setHelpMode(false); setHeard(null); setFeedback(""); setVerifiedCount(0);
      setPerformance(false); setRecording(false); setChecking(false); setLastRecorded(null);
      const first = a.segments[0];
      if (first && isReaderLine(a, first)) {
        setAwaitingTurn(true); setPlayIntent(false);
      } else {
        setPlayIntent(true);
      }
    }).catch((e) => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [storyId]);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current !== null) { window.clearTimeout(watchdogRef.current); watchdogRef.current = null; }
  }, []);

  const cancelAdvance = useCallback(() => {
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
  }, []);

  const silenceMine = useCallback(() => {
    afterMineRef.current = null;
    mineRef.current?.pause();
    if (mineUrlRef.current) { URL.revokeObjectURL(mineUrlRef.current); mineUrlRef.current = ""; }
    setHearingMine(false);
  }, []);

  useEffect(() => () => {
    cancelAdvance();
    silenceMine();
    clearWatchdog();
    micRequestRef.current++;
    recorderRef.current?.abort();
    recorderRef.current = null;
    if (storyId !== "fixture") dropStoryClips(storyId);
  }, [storyId, clearWatchdog, cancelAdvance, silenceMine]);

  const segments = artifact?.segments ?? [];
  const order = useMemo(() => {
    if (!artifact) return [];
    const flags = linesForLevel(segments, artifact.readerRole, level);
    const indices = segments.map((_, i) => i).filter((i) => flags[i]);
    return indices.length ? indices : segments.map((_, i) => i);
  }, [artifact, segments, level]);

  const segment: StorySegment | undefined = segments[current];
  const isReader = !!(artifact && segment && isReaderLine(artifact, segment));
  const audioSrc = segment && (!isReader || helpMode) ? segment.audio : undefined;

  const requestPlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const token = ++attemptRef.current;
    clearWatchdog();
    setStalled(false);
    const attempt = async () => {
      try {
        await audio.play();
        if (token === attemptRef.current) { setPlaying(!audio.paused); setStarted(true); }
      } catch {
        if (token === attemptRef.current) setPlaying(false);
      }
    };
    if (audio.error) audio.load?.();
    void attempt();
    watchdogRef.current = window.setTimeout(() => {
      watchdogRef.current = null;
      if (token !== attemptRef.current) return;
      const stalledNow = audio.paused || (audio.currentTime === 0 && audio.readyState < 2);
      if (!stalledNow) return;
      void audio.play().catch(() => undefined);
      watchdogRef.current = window.setTimeout(() => {
        watchdogRef.current = null;
        if (token !== attemptRef.current) return;
        if (audio.paused || (audio.currentTime === 0 && audio.readyState < 2)) {
          setStalled(true);
          setPlayIntent(false);
          setPlaying(false);
        }
      }, 1500);
    }, 1500);
  }, [clearWatchdog]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audioSrc) {
      clearWatchdog();
      attemptRef.current++;
      audio.pause();
      audio.removeAttribute("src");
      setPlaying(false);
      setActiveWord(-1);
      return;
    }
    if (audio.getAttribute("src") !== audioSrc) audio.src = audioSrc;
    setActiveWord(-1);
    // The story waits while a character is asking a recall question, then carries on.
    if (playIntent && !showRecall) requestPlay();
    else { clearWatchdog(); attemptRef.current++; audio.pause(); setPlaying(false); }
  }, [audioSrc, playIntent, showRecall, current, performance, requestPlay, clearWatchdog]);

  const words = segment?.words ?? [];

  const saveProgress = useCallback(async (linesRead: number) => {
    if (!artifact) return;
    await fetch("/api/progress", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ storyId: artifact.storyId, level: Math.max(0, READER_LEVELS.indexOf(level)), linesRead, wordsRead: linesRead * 10, completed: performance }),
    }).catch(() => undefined);
  }, [artifact, level, performance]);

  const finishScene = useCallback(() => {
    clearWatchdog();
    cancelAdvance();
    silenceMine();
    attemptRef.current++;
    setPlaying(false); setPlayIntent(false); setStarted(true);
    setPerformance(true);
    void saveProgress(verifiedCount);
  }, [saveProgress, verifiedCount, clearWatchdog, cancelAdvance, silenceMine]);

  // A microphone belongs to one turn: leaving the line closes it, even if the permission prompt is still open.
  const releaseMic = useCallback(() => {
    micRequestRef.current++;
    recorderRef.current?.abort();
    recorderRef.current = null;
    setOpeningMic(false);
    setRecording(false);
  }, []);

  const goTo = useCallback((index: number, autoPlay: boolean) => {
    if (!artifact) return;
    const seg = artifact.segments[index];
    if (!seg) return;
    cancelAdvance();
    silenceMine();
    releaseMic();
    setCurrent(index);
    setActiveWord(-1);
    setHelpMode(false);
    setHeard(null);
    const readerLine = isReaderLine(artifact, seg);
    if (readerLine) {
      setAwaitingTurn(true);
      setPlayIntent(false);
      setPlaying(false);
      setFeedback("");
    } else {
      setAwaitingTurn(false);
      setFeedback("");
      setPlayIntent(autoPlay);
    }
    if (autoPlay && !readerLine) setStarted(true);
  }, [artifact, releaseMic, cancelAdvance, silenceMine]);

  const advance = useCallback((autoPlay: boolean) => {
    if (!artifact) return;
    const pos = order.indexOf(current);
    if (pos < 0 || pos + 1 >= order.length) { finishScene(); return; }
    goTo(order[pos + 1], autoPlay);
  }, [artifact, order, current, goTo, finishScene]);

  const onEnded = useCallback(() => {
    clearWatchdog();
    attemptRef.current++;
    setPlaying(false);
    setActiveWord(-1);
    if (!segment) return;
    if (isReader) {
      if (helpMode) { setHelpMode(false); setPlayIntent(false); setAwaitingTurn(true); setFeedback(""); }
      return;
    }
    if (order.indexOf(current) + 1 >= order.length) { finishScene(); return; }
    advance(true);
  }, [segment, isReader, helpMode, order, current, advance, finishScene, clearWatchdog]);

  // Turns only ever move forward; past the reader's last line there is nothing left to jump to.
  const nextTurn = artifact ? order.slice(order.indexOf(current) + 1).find((i) => isReaderLine(artifact, segments[i])) : undefined;
  const sceneOver = order.indexOf(current) + 1 >= order.length;
  const readerLines = artifact ? segments.filter((s) => isReaderLine(artifact, s)) : [];
  const recorded = artifact ? readerLines.filter((s) => loadClip(artifact.storyId, s.id)) : [];

  function togglePlay() {
    const audio = audioRef.current;
    silenceMine();
    if (!segment) return;
    if (isReader && !helpMode) { setAwaitingTurn(true); return; }
    if (!audio || !audioSrc) return;
    if (playing) { clearWatchdog(); attemptRef.current++; audio.pause(); setPlaying(false); setPlayIntent(false); return; }
    setStarted(true);
    setPlayIntent(true);
    requestPlay();
  }

  function startPlay() {
    setStarted(true);
    setStalled(false);
    if (!segment) return;
    if (isReader) { setAwaitingTurn(true); return; }
    setPlayIntent(true);
    requestPlay();
  }

  function jumpToMyTurn() {
    if (!artifact) return;
    if (nextTurn === undefined) { finishScene(); return; }
    goTo(nextTurn, false);
  }

  function hearMine() {
    if (!artifact || !segment) return;
    if (hearingMine) { afterMine(); return; }
    const id = loadClip(artifact.storyId, segment.id) ? segment.id : lastRecorded;
    const clip = id === null ? null : loadClip(artifact.storyId, id);
    const mine = mineRef.current;
    if (!clip || !mine) return;
    const then = timerRef.current !== null ? "advance" : playing && !isReader ? "play" : null;
    cancelAdvance();
    silenceMine();
    afterMineRef.current = then;
    clearWatchdog();
    attemptRef.current++;
    audioRef.current?.pause();
    setPlaying(false); setPlayIntent(false); setHelpMode(false);
    mineUrlRef.current = URL.createObjectURL(clip);
    mine.src = mineUrlRef.current;
    setHearingMine(true);
    void mine.play().catch(() => { if (mineUrlRef.current) afterMine(); });
  }

  function afterMine() {
    const then = afterMineRef.current;
    silenceMine();
    if (then === "advance") { setHeard(null); advance(true); }
    else if (then === "play") setPlayIntent(true);
  }

  function prevLine() {
    const pos = order.indexOf(current);
    if (pos > 0) goTo(order[pos - 1], false);
  }

  async function toggleReadAloud() {
    if (!segment || !artifact) return;
    if (recording) {
      const rec = recorderRef.current;
      recorderRef.current = null;
      setRecording(false);
      if (!rec) return;
      setChecking(true);
      try {
        const { audio, mime } = await rec.finish();
        if (audio.size < 256) { setFeedback("We couldn't hear that. Try again, or tap to continue."); setChecking(false); setRecording(false); return; }
        saveClip(artifact.storyId, segment.id, audio);
        setLastRecorded(segment.id);
        const res = await fetch(`/api/stt?language=${encodeURIComponent(artifact.langCode)}`, {
          method: "POST",
          headers: { "content-type": mime || "audio/webm" },
          body: audio,
        });
        const data = (await res.json()) as { transcript?: string; message?: string; error?: string };
        if (!res.ok) {
          const code = data.error || "";
          const friendly = code === "QUOTA_REACHED"
            ? "You've reached today's read-aloud limit. Tap to continue, or come back tomorrow."
            : code === "CREDIT_EMPTY" || code === "CAP_REACHED"
              ? "Read-aloud is resting for now. Tap to continue."
              : code === "RATE_LIMITED"
                ? "It's busy right now. Try again, or tap to continue."
                : "We couldn't hear that. Try again, or tap to continue.";
          setFeedback(friendly);
          setChecking(false);
          return;
        }
        const outcome = evaluateAttempt(segment.text, data.transcript || "", "app");
        if (outcome.decision === "advance") {
          saveClip(artifact.storyId, segment.id, audio);
          const matched = new Set<number>();
          for (const pair of outcome.comparison.pairs) if (pair.weight >= 0.5) matched.add(pair.heardIndex);
          setAwaitingTurn(false);
          setFeedback(COPY.cheerAdvance);
          const nextVerified = verifiedCount + 1;
          setVerifiedCount(nextVerified);
          await saveProgress(nextVerified);
          setHeard({ tokens: outcome.comparison.heardWords, matched });
          setChecking(false);
          cancelAdvance();
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            setHeard(null);
            advance(true);
          }, 1200);
        } else {
          setChecking(false);
          setAwaitingTurn(true);
          const matchedFail = new Set<number>();
          for (const pair of outcome.comparison.pairs) if (pair.weight >= 0.5) matchedFail.add(pair.heardIndex);
          setHeard({ tokens: outcome.comparison.heardWords, matched: matchedFail });
          setFeedback(outcome.hardestWord ? `Try “${outcome.hardestWord}” once more, or tap to continue.` : COPY.holdHelp);
        }
      } catch {
        setChecking(false);
        setAwaitingTurn(true);
        setFeedback("We couldn't hear that. Try again, or tap to continue.");
      }
      return;
    }
    if (!hasMicrophone()) { setFeedback("Microphone is not available here — tap to continue."); return; }
    if (openingMic) return;
    silenceMine();
    const request = ++micRequestRef.current;
    setOpeningMic(true);
    setFeedback(COPY.openingMic);
    try {
      const recorder = await recordUtterance(15000);
      if (request !== micRequestRef.current) { recorder.abort(); return; }
      recorderRef.current = recorder;
      setOpeningMic(false);
      setRecording(true);
      setFeedback("Listening… read the line aloud, then press stop.");
    } catch {
      if (request !== micRequestRef.current) return;
      setOpeningMic(false);
      setFeedback("Microphone permission was not granted — tap to continue.");
    }
  }

  function hearFirst() {
    if (!segment) return;
    silenceMine();
    releaseMic();
    setFeedback("");
    setHelpMode(true);
    setAwaitingTurn(true);
    setStarted(true);
    setPlayIntent(true);
    requestPlay();
  }

  function tapContinue() {
    setAwaitingTurn(false);
    setFeedback("");
    advance(true);
  }

  useEffect(() => {
    if (!artifact) return;
    const pos = order.indexOf(current);
    if (pos < 0 && order.length) setCurrent(order[0]);
  }, [order, current, artifact]);

  if (error) {
    return (
      <div className="center-note" data-testid="stage-error">
        <h1>{COPY.appTitle}</h1>
        <p>{error}</p>
        <button className="btn primary" onClick={() => navigate("/")}>{COPY.backToPlays}</button>
      </div>
    );
  }
  if (!artifact) return <div className="center-note" data-testid="stage-loading" role="status">Opening the play…</div>;
  if (performance) {
    return (
      <Performance
        artifact={artifact}
        recordings={new Map(artifact.segments.flatMap((s) => { const clip = loadClip(artifact.storyId, s.id); return clip ? [[s.id, clip] as [number, Blob]] : []; }))}
        linesReadAloud={verifiedCount}
        midway={!sceneOver}
        onBack={() => {
          setPerformance(false);
          if (!sceneOver) { goTo(current, false); return; }
          const first = order[0] ?? 0;
          goTo(first, !isReaderLine(artifact, artifact.segments[first]));
        }}
        onReadOn={() => navigate(`/readon/${artifact.storyId}`)}
        onShelf={() => navigate("/")}
      />
    );
  }

  const figures = artifact.mode === "play" ? figuresForSpeakers(Array.from(new Set(segments.map((s) => s.speaker))), artifact.readerRole, artifact.kinds) : [];
  const visibleIndex = order.indexOf(current);
  const total = order.length;

  return (
    <div className={`reader-shell${awaitingTurn ? " turning" : ""}${recorded.length > 0 ? " has-kept" : ""}`} data-testid="reader" data-playing={playing ? "true" : "false"} data-story={artifact.storyId} data-lang={artifact.langCode}>
      <header className="topbar">
        <button className="toplink" onClick={() => navigate("/")}>← {COPY.shelf}</button>
        <div className="brand small-brand" data-testid="stage-title">{artifact.title}</div>
        <div className="header-tools">
          <button className="level-chip" data-testid="reading-level" onClick={() => setMenuOpen(true)}>{level === "one-role" ? "My lines" : level === "all-dialogue" ? "Dialogue" : "Whole page"}</button>
          <button className="icon-btn" onClick={() => setMenuOpen(true)} aria-label="Menu" data-testid="menu-button">≡</button>
        </div>
      </header>
      <main className="stage-main">
        <section className="stage" aria-label={`${artifact.title} stage`} data-testid="stage">
          <div className="stage-curtain-top" aria-hidden="true" />
          {(!started || stalled) && !awaitingTurn && (
            <div className="stage-start">
              <button className="btn primary" data-testid="start-play" onClick={startPlay}>▶ Tap to play</button>
              {loadError && <p className="stage-load-error" data-testid="stage-load-error" role="status">That voice didn't load. Check your connection, then tap to play.</p>}
            </div>
          )}
          <div className="puppets" data-testid="puppets">
            {figures.map((f) => {
              const meta = PUPPET_META[f.figure] ?? { headTop: 0.3, feet: 0.975, headX: 0.5 };
              return (
                <div key={f.speaker} className={`puppet${segment?.speaker === f.speaker ? " speaking" : ""}${f.isReader ? " reader" : ""}`} data-speaker={f.speaker}
                  style={{ "--head-top": `${meta.headTop * 100}%`, "--feet-top": `${meta.feet * 100}%`, "--head-x": `${meta.headX * 100}%` } as CSSProperties}>
                  {f.isReader && <span className="you-badge">You</span>}
                  <PuppetFigure figure={f.figure} lit={segment?.speaker === f.speaker} busy={playing && segment?.speaker === f.speaker} />
                  <span className="name">{f.label}</span>
                </div>
              );
            })}
          </div>
          <StoryLines
            segments={order.map((i) => segments[i])}
            mode={artifact.mode}
            current={visibleIndex < 0 ? 0 : visibleIndex}
            activeWord={activeWord}
            showMeaning={showMeaning}
            readerRole={artifact.readerRole}
            awaitingTurn={awaitingTurn}
            spokenHeard={heard}
            onMeaningClick={() => setShowMeaning(false)}
            onPick={(visibleIdx) => {
              const target = order[visibleIdx];
              if (target !== undefined && target !== current) goTo(target, false);
            }}
          />
          <div className="stage-foot">
            <span>{artifact.credits.author} · {artifact.credits.work}</span>
            <span>{storyId === "live" ? "Expires after 7 days · " : "Public domain · "}<button className="link-btn inline" onClick={() => navigate("/credits")}>{COPY.credits}</button></span>
          </div>
        </section>

        <div className="stage-below">
          <audio
            ref={audioRef}
            preload="auto"
            data-testid="player-audio"
            onPlay={() => { setPlaying(true); setStarted(true); setStalled(false); setLoadError(false); }}
            onPause={() => setPlaying(false)}
            onEnded={onEnded}
            onError={() => { setPlaying(false); setStalled(true); setPlayIntent(false); setLoadError(true); }}
            onTimeUpdate={(e) => {
              if (!segment) return;
              const ms = e.currentTarget.currentTime * 1000;
              if (!words.length) { setActiveWord(0); return; }
              const idx = timelineIndex(words, ms, segment.durationMs);
              const bounded = activeWordAt(words, ms, segment.durationMs);
              setActiveWord(bounded >= 0 ? bounded : idx);
            }}
          />
          <audio ref={mineRef} data-testid="mine-audio" onEnded={afterMine} />
          {recorded.length > 0 && (
            <KeptLines
              recorded={recorded.length}
              total={readerLines.length}
              onThisLine={recorded.some((s) => s.id === segment?.id)}
              hearing={hearingMine}
              disabled={recording || checking || openingMic}
              onHear={hearMine}
              onWatch={finishScene}
            />
          )}
          {awaitingTurn && isReader && (
            <YourTurn
              busy={playing}
              checking={checking}
              recording={recording}
              openingMic={openingMic}
              feedback={feedback}
              onReadAloud={toggleReadAloud}
              onHearFirst={hearFirst}
              onTapContinue={tapContinue}
            />
          )}
          {feedback && !awaitingTurn && <p className="feedback" role="status" data-testid="feedback">{feedback}</p>}
          {!awaitingTurn && (
            <>
              <div className="controls" data-testid="stage-controls" role="region" aria-label="Playback controls">
                <button className="ctrl" data-testid="prev-line" onClick={prevLine} aria-label="Previous line" disabled={visibleIndex <= 0}>◀</button>
                <button className="ctrl main" data-testid="play-toggle" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"} disabled={isReader && !helpMode}>
                  {playing ? "❚❚ Pause" : "▶ Play"}
                </button>
                <button className="ctrl" data-testid="my-turn" onClick={jumpToMyTurn} disabled={artifact.mode !== "play"}>{nextTurn === undefined ? COPY.finish : COPY.myTurn}</button>
              </div>
              <p className="stage-time" aria-hidden="true"><span data-testid="line-progress">Line {Math.max(1, visibleIndex + 1)} of {total}</span><span className="mid">Tap the line for its meaning</span><span>{Math.floor((segment?.durationMs ?? 0) / 1000)}s</span></p>
            </>
          )}
        </div>
      </main>
      {!awaitingTurn && (
        <footer className="reader-footer">
          <span>{artifact.credits.author} · {artifact.credits.work}</span>
          <button className="link-btn inline" onClick={() => navigate("/how-it-works")}>{COPY.howItWorks}</button>
        </footer>
      )}
      {menuOpen && (
        <Menu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          artifact={artifact}
          level={level}
          onLevel={(l) => { setLevel(l); setMenuOpen(false); }}
          meaning={showMeaning}
          onMeaning={setShowMeaning}
          onRecall={() => { setShowRecall(true); void saveProgress(verifiedCount); }}
          onNavigate={(to) => { setMenuOpen(false); navigate(to); }}
        />
      )}
      {showRecall && (
        <RecallModal storyId={artifact.storyId} langCode={artifact.langCode} onClose={() => setShowRecall(false)} onSaved={() => undefined} />
      )}
    </div>
  );
}
