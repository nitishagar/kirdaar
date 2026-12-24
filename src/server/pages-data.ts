import idgah from "../../public/pages/idgah/manifest.json";
import kabuliwala from "../../public/pages/kabuliwala/manifest.json";
import kalki from "../../public/pages/kalki/manifest.json";
import type { PageArtifact } from "../shared/contracts";

const artifacts = [idgah, kabuliwala, kalki] as unknown as PageArtifact[];

export function loadBundledArtifacts(): PageArtifact[] {
  return artifacts;
}

export function artifactFor(storyId: string): PageArtifact | undefined {
  return artifacts.find((a) => a.storyId === storyId);
}
