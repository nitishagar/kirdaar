import { useRef, useState } from "react";
import { COPY } from "./copy";

export function Upload({ navigate }: { navigate: (to: string) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState("hi-IN");

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMessage("");
    try {
      const form = new FormData();
      form.set("image", file);
      form.set("language", language);
      const res = await fetch("/api/page/parse", { method: "POST", body: form });
      const data = (await res.json()) as { jobId?: string; message?: string };
      if (!res.ok || !data.jobId) throw new Error(data.message || "Could not read that page.");
      setMessage("Reading your page…");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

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
          <select id="upload-language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="hi-IN">Hindi</option>
            <option value="bn-IN">Bengali</option>
            <option value="ta-IN">Tamil</option>
          </select>
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" data-testid="upload-file" onChange={(e) => onFile(e.target.files?.[0])} hidden />
          <button className="btn ghost block" data-testid="upload-choose" disabled={busy} onClick={() => inputRef.current?.click()}>{busy ? "Working…" : "📷 Choose or take a photo"}</button>
          <p className="small" data-testid="upload-message" role="status">{message || COPY.ownPagePrivacy}</p>
        </div>
        <button className="btn ghost" onClick={() => navigate("/")}>{COPY.backToPlays}</button>
      </main>
    </div>
  );
}
