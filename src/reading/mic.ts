export type LiveRecorder = { finish: () => Promise<{ audio: Blob; mime: string }>; abort: () => void };

export function hasMicrophone(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

function chooseMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const candidate of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "";
}

export async function recordUtterance(limitMs = 15000): Promise<LiveRecorder> {
  if (!hasMicrophone()) throw new Error("Microphone is not available here.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mime = chooseMime();
  const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  const parts: Blob[] = [];
  let settled = false;
  let resolveDone: (result: { audio: Blob; mime: string }) => void = () => {};
  let rejectDone: (err: Error) => void = () => {};
  const done = new Promise<{ audio: Blob; mime: string }>((res, rej) => { resolveDone = res; rejectDone = rej; });
  const release = () => stream.getTracks().forEach((t) => t.stop());
  recorder.ondataavailable = (ev) => { if (ev.data?.size) parts.push(ev.data); };
  recorder.onstop = () => {
    release();
    if (settled) return;
    settled = true;
    resolveDone({ audio: new Blob(parts, { type: recorder.mimeType || mime || "audio/webm" }), mime: recorder.mimeType || mime || "audio/webm" });
  };
  recorder.onerror = () => {
    release();
    if (!settled) { settled = true; rejectDone(new Error("Recording failed.")); }
  };
  recorder.start();
  const timeout = window.setTimeout(() => { if (recorder.state !== "inactive") recorder.stop(); }, limitMs);
  return {
    finish: () => { window.clearTimeout(timeout); if (recorder.state !== "inactive") recorder.stop(); return done; },
    abort: () => { window.clearTimeout(timeout); settled = true; if (recorder.state !== "inactive") recorder.stop(); release(); },
  };
}
