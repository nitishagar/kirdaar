import { useEffect, useRef, useState } from "react";
import type { RecallQuestion } from "../shared/contracts";
import { recordUtterance, hasMicrophone, type LiveRecorder } from "../reading/mic";
import { answerOrder } from "../reading/recall";
import { ANSWER_PRIVACY, PRIVACY_SENTENCE } from "./copy";
import { PuppetFigure, figureForSpeaker } from "./Puppets";

type ItemView = RecallQuestion & { dueAt: number | null; nextDueDate: string | null; intervalDays: number; ease: number; reps: number; updatedAt: number | null };
type AnswerResult = { grade: number; nextDueDate: string; intervalDays: number; preview: boolean; written: boolean };

export function RecallModal({ storyId, langCode, onClose, onSaved }: { storyId: string; langCode: string; onClose: () => void; onSaved?: () => void }) {
  const [items, setItems] = useState<ItemView[] | null>(null);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [answer, setAnswer] = useState("");
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [showType, setShowType] = useState(false);
  const [promptPlaying, setPromptPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [tidied, setTidied] = useState(false);
  const recorderRef = useRef<LiveRecorder | null>(null);
  const closedRef = useRef(false);
  const promptAudioRef = useRef<HTMLAudioElement | null>(null);
  const nextAudioRef = useRef<HTMLAudioElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    closedRef.current = false;
    return () => { closedRef.current = true; recorderRef.current?.abort(); recorderRef.current = null; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/recall/prompt?storyId=${encodeURIComponent(storyId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Could not load the question."))))
      .then((d: { items: ItemView[] }) => { if (!cancelled) setItems(d.items); })
      .catch((e) => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [storyId]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key === "Tab" && dialogRef.current) {
        const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])"))
          .filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); if (previous && document.contains(previous)) previous.focus(); };
  }, [onClose]);

  const item = items?.[index];

  useEffect(() => {
    if (item?.promptAudio && promptAudioRef.current) {
      promptAudioRef.current.src = item.promptAudio;
      promptAudioRef.current.play().catch(() => undefined);
    }
  }, [item?.id, item?.promptAudio]);

  useEffect(() => {
    if (result && item && nextAudioRef.current) {
      const days = result.intervalDays >= 7 ? "7" : result.intervalDays >= 3 ? "3" : "1";
      const src = item.nextAskAudios?.[days] || item.nextAskAudio;
      if (src) { nextAudioRef.current.src = src; nextAudioRef.current.play().catch(() => undefined); }
    }
  }, [result, item]);

  async function submit() {
    if (!item) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/recall/answer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ storyId, itemId: item.id, preview, expectedUpdatedAt: item.updatedAt, ...(selected !== null ? { optionIndex: selected } : { answer }) }),
      });
      const data = (await res.json()) as AnswerResult & { message?: string };
      if (!res.ok) { setError(data.message || "Could not check that answer."); return; }
      setResult(data);
      if (data.written) onSaved?.();
    } catch {
      setError("Could not reach the server.");
    } finally { setBusy(false); }
  }

  async function answerByVoice() {
    if (recording) {
      const rec = recorderRef.current;
      recorderRef.current = null;
      setRecording(false);
      if (!rec) return;
      setBusy(true);
      try {
        const { audio, mime } = await rec.finish();
        const res = await fetch(`/api/stt?language=${encodeURIComponent(langCode)}&for=answer`, { method: "POST", headers: { "content-type": mime || "audio/webm" }, body: audio });
        const data = (await res.json()) as { transcript?: string; message?: string };
        if (!res.ok) {
          const code = (data as { error?: string }).error || "";
          setError(code === "QUOTA_REACHED" ? "You've reached today's read-aloud limit. Tap an answer instead." : "We couldn't hear that. Try again, or tap an answer.");
        } else if (data.transcript) { setAnswer(data.transcript); setSelected(null); setShowType(true); setTidied(true); }
        else setError("We couldn't hear that. Try again, or tap an answer.");
      } catch { setError("Recording failed; tap an answer instead."); }
      finally { setBusy(false); }
      return;
    }
    try {
      const recorder = await recordUtterance(15000);
      // The question may have been closed while the permission prompt was open.
      if (closedRef.current || recorderRef.current) { recorder.abort(); return; }
      recorderRef.current = recorder;
      setRecording(true); setError("");
    } catch { setError("Microphone unavailable here; tap an answer instead."); }
  }

  function nextQuestion() {
    setResult(null); setSelected(null); setAnswer(""); setTidied(false);
    setIndex((i) => Math.min((items?.length ?? 1) - 1, i + 1));
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="modal-card recall-card" role="dialog" aria-modal="true" aria-label="A question from yesterday" data-testid="recall-modal" ref={dialogRef} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div><p className="eyebrow">A question from yesterday</p><h2>{item?.askedBy ? `${item.askedBy} asks what happened.` : "A character asks what happened."}</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close recall">×</button>
        </div>
        {!items && !error && <p className="muted" role="status">Loading the question…</p>}
        {error && <p className="form-error" role="alert" data-testid="recall-error">{error}</p>}
        {item && (
          <audio ref={promptAudioRef} data-testid="recall-prompt-audio" preload="auto" hidden onPlay={() => setPromptPlaying(true)} onPause={() => setPromptPlaying(false)} onEnded={() => setPromptPlaying(false)} />
        )}
        {item && result && <audio ref={nextAudioRef} data-testid="recall-next-audio" preload="auto" hidden />}
        {items && item && !result && (
          <div className="recall-body">
            {item.nextDueDate && <p className="muted" data-testid="recall-scheduled">Next ask: <strong>{item.nextDueDate}</strong></p>}
            <div className="recall-asker-row">
              <div className="recall-portrait" data-testid="recall-portrait" aria-hidden="true">
                <PuppetFigure figure={figureForSpeaker(item.askedBy || "") ?? "amina"} lit={promptPlaying} busy={promptPlaying} />
              </div>
              <div className="recall-voice">
                {item.askedBy && <p className="recall-asker">{item.askedBy}</p>}
                <button className="btn ghost small" data-testid="recall-play-prompt" onClick={() => {
                  const audio = promptAudioRef.current;
                  if (!audio) return;
                  if (audio.paused) void audio.play().catch(() => undefined);
                  else audio.pause();
                }}>{promptPlaying ? "❚❚ Pause voice" : "▶ Play voice"}</button>
              </div>
            </div>
            <p className="recall-question" data-testid="recall-question">{item.question}</p>
            {item.question_en && <p className="muted small">{item.question_en}</p>}
            <div className="recall-options" role="group" aria-label="Answer choices">
              {answerOrder(item.id, item.options.length).map((i) => (
                <button key={i} className={`recall-option${selected === i ? " selected" : ""}`} data-testid={`recall-option-${i}`} aria-pressed={selected === i} onClick={() => { setSelected(i); setAnswer(""); setTidied(false); }}>
                  {item.options[i].text}
                </button>
              ))}
            </div>
            {showType ? (
              <>
                <label className="field-label" htmlFor="recall-answer">Type what you remember</label>
                <textarea id="recall-answer" data-testid="recall-answer" rows={2} value={answer} onChange={(e) => { setAnswer(e.target.value); setSelected(null); setTidied(false); }} placeholder="Type what you remember…" />
                {tidied && <p className="muted small" data-testid="recall-tidied">We tidied what you said. Change anything we got wrong.</p>}
              </>
            ) : (
              <button className="link-btn" data-testid="recall-type-link" onClick={() => setShowType(true)}>Type an answer instead</button>
            )}
            <div className="recall-controls">
              <button className="btn primary" data-testid="recall-voice" onClick={answerByVoice} disabled={!hasMicrophone() || busy}>{recording ? "Stop recording" : "Answer by voice"}</button>
              <button className="btn gold" data-testid="recall-submit" onClick={submit} disabled={busy || (selected === null && !answer.trim())}>{busy ? "Checking…" : "Check my answer"}</button>
            </div>
            <label className="check-label recall-preview"><input type="checkbox" checked={preview} data-testid="recall-preview" onChange={(e) => setPreview(e.target.checked)} /> Just trying it — don&rsquo;t change my schedule</label>
            <p className="privacy-line" data-testid="recall-privacy-sentence">{PRIVACY_SENTENCE} {ANSWER_PRIVACY}</p>
          </div>
        )}
        {result && item && (
          <div className="recall-result" data-testid="recall-result">
            <p className={`grade-badge${result.grade === 3 ? " good" : result.grade > 0 ? " almost" : " neutral"}`}>{result.grade === 3 ? "Well remembered" : result.grade > 0 ? "Nearly there" : "Not quite"}</p>
            <p>{result.grade === 3 ? "You remembered all of it." : result.grade >= 1 ? "You remembered part of it — that is enough to keep going." : "No match this time; the story will come back sooner."}</p>
            {item.storyLine && (
              <div className="recall-story-line" data-testid="recall-story-line">
                <p className="eyebrow">From the story</p>
                <p className="story-line-text" lang={langCode}>{item.storyLine.text}</p>
                <p className="story-line-en">{item.storyLine.text_en}</p>
              </div>
            )}
            <p data-testid="recall-next-date">Next recall: <strong>{result.nextDueDate}</strong> (in {result.intervalDays} day{result.intervalDays === 1 ? "" : "s"})</p>
            <p className="muted">{result.preview ? "Just trying it — your schedule was not changed." : "Saved to your reading schedule."}</p>
            <div className="modal-actions">
              {items && index + 1 < items.length && <button className="btn ghost" onClick={nextQuestion}>Next question</button>}
              <button className="btn primary" onClick={onClose}>Back to the page</button>
            </div>
          </div>
        )}
        {items && items.length === 0 && <p className="muted">No questions for this story yet.</p>}
      </div>
    </div>
  );
}
