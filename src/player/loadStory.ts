import type { PageArtifact } from "../shared/contracts";
import { COPY } from "./copy";

// The site answers an unknown address with its own HTML page and status 200, so the type is checked too.
export async function fetchManifest(url: string, missing: string = COPY.storyNotFound): Promise<PageArtifact> {
  const res = await fetch(url);
  if (res.status === 404 || (res.ok && !(res.headers.get("content-type") || "").includes("json"))) throw new Error(missing);
  if (!res.ok) throw new Error(COPY.storyNotLoaded);
  return (await res.json()) as PageArtifact;
}

/** A story id from the address bar, or "" when the address is not valid text. */
export function storyIdFrom(part: string): string {
  try { return decodeURIComponent(part); } catch { return ""; }
}
