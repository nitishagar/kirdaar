// Performance audio exists only in this page's memory and disappears on unload.
const clips = new Map<string, Blob>();
export function clipKey(storyId: string, segmentId: number): string { return `${storyId}:${segmentId}`; }
export function saveClip(storyId: string, segmentId: number, audio: Blob): void { clips.set(clipKey(storyId, segmentId), audio); }
export function loadClip(storyId: string, segmentId: number): Blob | null { return clips.get(clipKey(storyId, segmentId)) ?? null; }
export function dropStoryClips(storyId: string): void {
  for (const key of [...clips.keys()]) if (key.startsWith(`${storyId}:`)) clips.delete(key);
}
export function dropAllClips(): void { clips.clear(); }
export function clipCount(): number { return clips.size; }
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => dropAllClips());
  window.addEventListener("beforeunload", () => dropAllClips());
}
