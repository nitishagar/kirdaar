import { useCallback, useEffect, useState } from "react";
import { Landing } from "./Landing";
import { Stage } from "./Stage";
import { InfoPage } from "./InfoPage";
import { ReadOn } from "./ReadOn";
import { Upload } from "./Upload";
import { storyIdFrom } from "./loadStory";

function routePath(): string {
  return typeof window === "undefined" ? "/" : window.location.pathname;
}

export function App() {
  const [path, setPath] = useState(routePath);

  useEffect(() => {
    const onPop = () => setPath(routePath());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    const url = new URL(to, window.location.origin);
    if (url.pathname + url.search !== window.location.pathname + window.location.search) window.history.pushState({}, "", url.pathname + url.search);
    setPath(url.pathname);
    window.scrollTo({ top: 0 });
  }, []);

  if (path === "/" || path === "") return <Landing navigate={navigate} />;
  const readMatch = path.match(/^\/read\/([^/]+)$/);
  if (readMatch) return <Stage key={readMatch[1]} storyId={storyIdFrom(readMatch[1])} navigate={navigate} />;
  const readonMatch = path.match(/^\/readon\/([^/]+)$/);
  if (readonMatch) return <ReadOn key={readonMatch[1]} storyId={storyIdFrom(readonMatch[1])} navigate={navigate} />;
  if (path === "/how-it-works") return <InfoPage kind="how-it-works" navigate={navigate} />;
  if (path === "/credits") return <InfoPage kind="credits" navigate={navigate} />;
  if (path === "/privacy") return <InfoPage kind="privacy" navigate={navigate} />;
  if (path === "/upload") return <Upload navigate={navigate} />;
  return <Landing navigate={navigate} />;
}
