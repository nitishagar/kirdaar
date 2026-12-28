import { useEffect, useRef, useState } from "react";
import { ARTIFACT_VERSION, LANGUAGE_NAMES, LANGUAGES, LIMITS, TIMING_VERSION, type LanguageCode, type PageArtifact, type SpeakerKind, type StorySegment, type WordTiming } from "../shared/contracts";
import { COPY } from "./copy";

type CastSegment = { id: number; text: string; speaker: string; emotion: string; charStart: number; charEnd: number; kind: string; isReader?: boolean };
type CastResponse = { jobId: string; mode: "play" | "narration"; readerRole: string; castNote: string; voices: Record<string, string>; kinds?: Record<string, SpeakerKind>; speakers: string[]; sourceText: string; segments: CastSegment[] };
type LineResponse = { index: number; speaker: string; voice: string; audio: string; durationMs: number; meaning: string; timings: WordTiming[] | null; words: WordTiming[] };

type Phase = "idle" | "reading" | "casting" | "voicing" | "done" | "error";

const LANG_CHOICES = LANGUAGES.map((code) => ({ key: LANGUAGE_NAMES[code].toLowerCase(), code, label: LANGUAGE_NAMES[code] }));

function friendlyError(code: string, message: string): string {
  if (code === "QUOTA_REACHED") return COPY.pagesUsedUp;
  if (code === "CAP_REACHED" || code === "CREDIT_EMPTY") return "Live voices are resting right now. The bundled plays are still here.";
  return message || "We could not turn that page into a play right now. The bundled plays are still here.";
}

const LINES_AT_ONCE = 3;

function hasTouch(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
}

export function Upload({ navigate }: { navigate: (to: string) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const openStageRef = useRef<HTMLButtonElement | null>(null);
  const cancelledRef = useRef(false);
  const userScrolledRef = useRef(false);
  const [languageKey, setLanguageKey] = useState("hindi");
  const language = LANG_CHOICES.find((c) => c.key === languageKey)?.code ?? "hi-IN";
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [jobId, setJobId] = useState("");
  const [cast, setCast] = useState<CastResponse | null>(null);
  const [lines, setLines] = useState<Array<LineResponse | null>>([]);
  const [overrides, setOverrides] = useState<Record<number, string>>({});
  const [playing, setPlaying] = useState(false);
  const [firstPlaying, setFirstPlaying] = useState(false);
  const [quotaNote, setQuotaNote] = useState("");
  const [pagesLeft, setPagesLeft] = useState<number | null>(null);

  async function refreshPagesLeft() {
    try {
      const res = await fetch("/api/page/left");
      if (!res.ok) return;
      const { left } = (await res.json()) as { left?: number };
      if (typeof left === "number") setPagesLeft(left);
    } catch { /* the server still refuses a page over the limit */ }
  }

  useEffect(() => { void refreshPagesLeft(); }, []);
  useEffect(() => {
    const onScroll = () => { userScrolledRef.current = true; };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => () => { cancelledRef.current = true; audioRef.current?.pause(); }, []);
  useEffect(() => {
    if (phase !== "done" || userScrolledRef.current) return;
    openStageRef.current?.scrollIntoView({ block: "nearest" });
  }, [phase]);

  function reset() {
    cancelledRef.current = false;
    audioRef.current?.pause();
    setError(""); setMessage(""); setCast(null); setLines([]); setOverrides({});
    setPlaying(false); setFirstPlaying(false); setQuotaNote(""); setPhase("idle"); setJobId("");
  }

  function fail(code: string, msg: string) {
    if (cancelledRef.current) return;
    setPhase("error");
    setMessage("");
    setError(friendlyError(code, msg));
    void refreshPagesLeft();
  }

  async function wait(ms: number) {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function onFile(file: File | undefined, langCode: LanguageCode = language) {
    if (!file) return;
    reset();
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { fail("INVALID_INPUT", "Send a PNG, JPEG or WebP photo."); return; }
    if (file.size === 0) { fail("INVALID_INPUT", "The photo is empty."); return; }
    if (file.size > LIMITS.imageBytes) { fail("INVALID_INPUT", "The photo is larger than 10 MiB."); return; }
    setFileName(file.name);
    setPhase("reading");
    setMessage("Reading your page");
    try {
      const form = new FormData();
      form.set("image", file);
      form.set("language", langCode);
      const parseRes = await fetch("/api/page/parse", { method: "POST", body: form });
      const parsed = (await parseRes.json()) as { jobId?: string; error?: string; message?: string };
      if (!parseRes.ok || !parsed.jobId) { fail(parsed.error || "INVALID_INPUT", parsed.message || ""); return; }
      const id = parsed.jobId;
      setJobId(id);
      const deadline = Date.now() + LIMITS.visionDeadlineMs;
      let text = "";
      let first = true;
      while (!cancelledRef.current) {
        if (Date.now() > deadline) { fail("PROVIDER_ERROR", "Reading the page took too long."); return; }
        if (!first) await wait(LIMITS.visionPollMs);
        first = false;
        const pollRes = await fetch(`/api/page/parse/${encodeURIComponent(id)}`);
        const poll = (await pollRes.json()) as { status?: string; text?: string; message?: string; error?: string };
        if (!pollRes.ok) { fail(poll.error || "PROVIDER_ERROR", poll.message || ""); return; }
        if (poll.status === "failed") { fail("PROVIDER_ERROR", poll.message || "We could not read that page."); return; }
        if (poll.status === "completed") { text = poll.text || ""; break; }
        setMessage("Reading your page");
      }
      if (cancelledRef.current) return;
      if (!text) { fail("INVALID_INPUT", "The page had no readable text."); return; }
      setPhase("casting");
      setMessage("Casting the speakers");
      const castRes = await fetch("/api/page/cast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId: id }) });
      const castData = (await castRes.json()) as CastResponse & { error?: string; message?: string };
      if (!castRes.ok) { fail(castData.error || "PROVIDER_ERROR", castData.message || ""); return; }
      setCast(castData);
      const initialLines: Array<LineResponse | null> = castData.segments.map(() => null);
      setLines(initialLines);
      setPhase("voicing");
      const completed = [...initialLines];
      const count = castData.segments.length;
      let stopped = false;
      const voiceLine = async (i: number) => {
        const speaker = overrides[castData.segments[i].id] || castData.segments[i].speaker;
        const lineRes = await fetch("/api/page/line", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ jobId: id, index: i, speaker }),
        });
        const line = (await lineRes.json()) as LineResponse & { error?: string; message?: string };
        if (stopped || cancelledRef.current) return;
        if (!lineRes.ok) { stopped = true; fail(line.error || "PROVIDER_ERROR", line.message || ""); return; }
        completed[i] = line;
        setLines([...completed]);
        const ready = completed.filter(Boolean).length;
        if (ready < count) setMessage(`Voicing line ${ready + 1} of ${count}`);
      };
      setMessage(`Voicing line 1 of ${count}`);
      await voiceLine(0);
      if (stopped || cancelledRef.current) return;
      if (audioRef.current && completed[0]) {
        audioRef.current.src = completed[0].audio;
        audioRef.current.currentTime = 0;
        try { await audioRef.current.play(); } catch { /* user can press play */ }
        await wait(80);
        if (!cancelledRef.current) setFirstPlaying(true);
      }
      // The reader is already listening to line 1; the rest are voiced a few at a time.
      let nextLine = 1;
      await Promise.all(Array.from({ length: LINES_AT_ONCE }, async () => {
        while (!stopped && !cancelledRef.current && nextLine < count) await voiceLine(nextLine++);
      }));
      if (stopped) return;
      if (cancelledRef.current) return;
      setPhase("done");
      setMessage("Your page is ready");
      setQuotaNote("The photo was read once and not kept.");
      void refreshPagesLeft();
      const artifact = buildArtifact(castData, completed as LineResponse[], langCode, id);
      sessionStorage.setItem("kirdaar-live-artifact", JSON.stringify(artifact));
    } catch {
      fail("PROVIDER_ERROR", "We could not reach the server.");
    }
  }

  async function trySample() {
    if (working || usedUp) return;
    setLanguageKey("hindi");
    reset();
    setPhase("reading"); // a second tap while the picture loads must not spend another page
    try {
      const res = await fetch("/sample/page-hindi.jpg");
      if (!res.ok) throw new Error("Could not fetch the sample page.");
      const blob = await res.blob();
      const file = new File([blob], "page-hindi.jpg", { type: blob.type || "image/jpeg" });
      await onFile(file, "hi-IN");
    } catch {
      fail("PROVIDER_ERROR", "We could not load the sample page. Check your connection and try again.");
    }
  }

  async function recast(index: number) {
    if (!jobId || !cast) return;
    const segment = cast.segments[index];
    const choices = ["narrator", ...cast.speakers.filter((s) => s !== "narrator")];
    const current = overrides[segment.id] || segment.speaker;
    const next = choices[(choices.indexOf(current) + 1) % choices.length] ?? segment.speaker;
    const updated = { ...overrides, [segment.id]: next };
    setOverrides(updated);
    try {
      const res = await fetch("/api/page/line", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId, index, speaker: next }),
      });
      const line = (await res.json()) as LineResponse & { error?: string; message?: string };
      if (!res.ok) return;
      const nextLines = [...lines];
      nextLines[index] = line;
      setLines(nextLines);
      if (index === 0 && audioRef.current) { audioRef.current.src = line.audio; }
      const completed = nextLines.filter((l): l is LineResponse => !!l);
      if (completed.length === cast.segments.length) {
        sessionStorage.setItem("kirdaar-live-artifact", JSON.stringify(buildArtifact(cast, completed, language, jobId)));
      }
    } catch {
      // keep the previous speaker if recast fails
    }
  }

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio || !lines[0]) return;
    if (playing) { audio.pause(); setPlaying(false); }
    else { audio.play().then(() => setPlaying(true)).catch(() => undefined); }
  }

  const total = cast?.segments.length ?? 0;
  const voiced = lines.filter(Boolean).length;
  const doneAll = phase === "done";
  const working = phase === "reading" || phase === "casting" || phase === "voicing";
  const usedUp = pagesLeft === 0;
  const pick = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.value = ""; // choosing the same photo again must still count as a change
    input.click();
  };

  return (
    <div className="phone-shell upload-page" data-testid="upload-page">
      <header className="topbar">
        <button className="toplink" onClick={() => navigate("/")}>← {COPY.shelf}</button>
        <div className="brand small-brand">{COPY.uploadTitle}</div>
        <span className="top-spacer" />
      </header>
      <main className="upload-main">
        <p className="eyebrow">Photograph a page</p>
        <h1>{COPY.uploadTitle}</h1>
        <p className="small">{COPY.uploadDayNote}</p>
        <div className="sheet">
          <label className="field-label" htmlFor="upload-language">Story language</label>
          <select id="upload-language" value={languageKey} onChange={(e) => setLanguageKey(e.target.value)} disabled={working}>
            {LANG_CHOICES.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
          </select>
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" data-testid="upload-file" onChange={(e) => onFile(e.target.files?.[0])} hidden />
          {/* Android opens a gallery without a camera for the input above, so the camera has its own. */}
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" data-testid="upload-camera-file" onChange={(e) => onFile(e.target.files?.[0])} hidden />
          {hasTouch() && <button className="btn primary block" data-testid="upload-camera" disabled={working || usedUp} onClick={() => pick(cameraRef.current)}>📷 Take a photo</button>}
          <button className="btn ghost block" data-testid="upload-choose" disabled={working || usedUp} onClick={() => pick(inputRef.current)}>Choose a photo</button>
          <button className="btn ghost block sample-btn" data-testid="upload-sample" disabled={working || usedUp} onClick={trySample}>
            <img className="sample-thumb" src="/sample/page-hindi.jpg" alt="" width={34} height={38} />
            <span>Try our sample page</span>
          </button>
          <p className="small upload-message" data-testid="upload-message" role="status">{message || COPY.ownPagePrivacy}</p>
          {pagesLeft !== null && !working && !error && (
            <p className="small" data-testid="upload-pages-left">{usedUp ? COPY.pagesUsedUp : `${pagesLeft} ${pagesLeft === 1 ? "page" : "pages"} left today.`}</p>
          )}
        </div>
        {fileName && <p className="small" data-testid="upload-file-name">{fileName} · {LANGUAGE_NAMES[language]}</p>}
        {(phase === "reading" || phase === "casting" || phase === "voicing" || phase === "done") && (
          <div className="sheet progress-sheet" data-testid="upload-progress">
            <div className={`step${phase === "reading" ? " now" : " done"}`} data-testid="step-reading"><span className="st">{phase === "reading" ? "…" : "✓"}</span><span>Reading your page</span></div>
            <div className={`step${phase === "casting" ? " now" : phase === "reading" ? " todo" : " done"}`} data-testid="step-casting"><span className="st">{phase === "casting" ? "…" : phase === "reading" ? "2" : "✓"}</span><span>Casting the speakers</span></div>
            <div className={`step${phase === "voicing" ? " now" : phase === "done" ? " done" : " todo"}`} data-testid="step-voicing"><span className="st">{phase === "done" ? "✓" : "3"}</span><span>{total ? `Voicing line ${Math.min(total, voiced + (phase === "done" ? 0 : 1))} of ${total}` : "Voicing each line"}</span></div>
            <div className={`step${phase === "done" ? " done" : " todo"}`} data-testid="step-meanings"><span className="st">{phase === "done" ? "✓" : "4"}</span><span>English meanings line by line</span></div>
            <div className="progresslane"><i style={{ width: `${total ? Math.round((voiced / total) * 100) : 10}%` }} /></div>
            {doneAll && (
              <button ref={openStageRef} className="btn primary block" data-testid="upload-open-stage" onClick={() => navigate("/read/live")}>Open the stage</button>
            )}
            {quotaNote && <p className="small" data-testid="upload-quota-note">{quotaNote}</p>}
          </div>
        )}
        {cast && (
          <section className="sheet cast-sheet" data-testid="upload-cast" aria-label="Cast">
            <p className="small" data-testid="cast-note">{cast.castNote}</p>
            <div className="cast-list">
              {cast.segments.map((seg, i) => (
                <button key={seg.id} className="cast-line" data-testid={`cast-line-${i}`} data-audio-url={lines[i]?.audio || ""} onClick={() => recast(i)} title="Tap to change who says this line">
                  <span className="cast-speaker">{lines[i]?.speaker || overrides[seg.id] || seg.speaker}</span>
                  <span className="cast-text">{seg.text}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <audio ref={audioRef} preload="auto" data-testid="upload-audio" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
        {lines[0] && (
          <section className="sheet upload-player" data-testid="upload-player" data-playing={playing ? "true" : "false"} data-first-playing={firstPlaying ? "true" : "false"}>
            <div className="row between">
              <strong data-testid="upload-playing-line">Playing line 1</strong>
              <button className="btn ghost small" data-testid="upload-play-toggle" onClick={togglePlay}>{playing ? "Pause" : "Play"}</button>
            </div>
            <p className="upload-line-text">{cast?.segments[0]?.text}</p>
            {lines[0]?.meaning && <p className="small">{lines[0].meaning}</p>}
          </section>
        )}
        {error && (
          <section className="sheet error-sheet" data-testid="upload-error" role="alert">
            <p>{error}</p>
            <button className="btn ghost small" data-testid="upload-back" onClick={() => navigate("/")}>{COPY.backToPlays}</button>
          </section>
        )}
        {doneAll && (
          <div className="upload-actions">
            <button className="btn ghost" data-testid="upload-back-plays" onClick={() => navigate("/")}>{COPY.backToPlays}</button>
          </div>
        )}
      </main>
    </div>
  );
}

function buildArtifact(cast: CastResponse, lines: LineResponse[], langCode: LanguageCode, jobId: string): PageArtifact {
  const segments: StorySegment[] = cast.segments.map((seg, i) => {
    const line = lines[i];
    const words = line?.timings ?? [];
    return {
      id: seg.id, speaker: line?.speaker || seg.speaker, text: seg.text,
      audio: line?.audio || "", durationMs: line?.durationMs || 600,
      meaning: line?.meaning || "",
      charStart: seg.charStart, charEnd: seg.charEnd,
      isReader: cast.mode === "play" && (line?.speaker || seg.speaker) === cast.readerRole,
      words, timings: line?.timings ?? null,
    };
  });
  const language = LANGUAGE_NAMES[langCode];
  return {
    version: ARTIFACT_VERSION, timingVersion: TIMING_VERSION,
    storyId: `live-${jobId.slice(0, 8)}`, title: "Your page", titleEn: "Your page",
    language, langCode, tone: "gold", blurb: "A page you photographed, cast as a voice play.",
    readerRole: cast.readerRole, mode: cast.mode,
    provider: "sarvam", model: "bulbul:v4-flash", voices: cast.voices, kinds: cast.kinds,
    placeholderAudio: false, castNote: cast.castNote,
    credits: { author: "Your upload", authorDeathYear: 0, work: "Private upload", sourceUrl: "https://kirdaar.applair.in/", licence: "Private to this session; kept for up to 7 days." },
    sourceText: cast.sourceText, segments,
    recall: [{
      id: `live-${jobId.slice(0, 8)}-1`, question: "What happened on your page?", keyPoints: ["page", "play"],
      options: [
        { text: "The page became a play I can hear", grade: 3 },
        { text: "The page disappeared", grade: 0 },
        { text: "Nothing happened", grade: 0 },
      ],
    }],
  };
}
