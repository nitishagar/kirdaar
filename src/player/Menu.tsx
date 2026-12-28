import { useEffect, useRef } from "react";
import { COPY, PRIVACY_SENTENCE } from "./copy";
import type { PageArtifact } from "../shared/contracts";
import { READER_LEVELS, type ReaderLevel } from "../reading/follow";

export type MenuProps = {
  open: boolean;
  onClose: () => void;
  artifact: PageArtifact;
  level: ReaderLevel;
  onLevel: (level: ReaderLevel) => void;
  meaning: boolean;
  onMeaning: (on: boolean) => void;
  onRecall: () => void;
  onNavigate: (path: string) => void;
};

const LEVEL_LABEL: Record<ReaderLevel, string> = {
  "one-role": "My lines only",
  "all-dialogue": "All dialogue",
  "whole-page": "Whole page",
};

export function Menu(props: MenuProps) {
  const { open, onClose, artifact, level, onLevel, meaning, onMeaning, onRecall, onNavigate } = props;
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key === "Tab" && dialogRef.current) {
        const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])")).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); if (previous && document.contains(previous)) previous.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  const ownPage = artifact.storyId.startsWith("live-") || artifact.credits.author === "Your upload";
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="modal-card menu-card" role="dialog" aria-modal="true" aria-label="Menu" data-testid="menu" ref={dialogRef} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">{artifact.title}</p>
            <h2>Menu</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close menu" data-testid="menu-close">×</button>
        </div>
        <div className="menu-list">
          <button className="menu-item" data-testid="meaning-toggle" onClick={() => onMeaning(!meaning)}>
            <span>{meaning ? "Hide English meaning" : "Show English meaning"}</span><span className="arrow">›</span>
          </button>
          <div className="menu-section">
            <span className="menu-label">Reading level</span>
            <div className="level-row" role="group" aria-label="Reading level">
              {READER_LEVELS.map((l) => (
                <button key={l} className={`level-chip${level === l ? " on" : ""}`} data-testid={`level-${l}`} aria-pressed={level === l} onClick={() => onLevel(l)}>
                  {LEVEL_LABEL[l]}
                </button>
              ))}
            </div>
          </div>
          {!ownPage && (
            <button className="menu-item" data-testid="menu-recall" onClick={() => { onClose(); onRecall(); }}>
              <span>A question from yesterday</span><span className="arrow">›</span>
            </button>
          )}
          <button className="menu-item" onClick={() => onNavigate(`/readon/${artifact.storyId}`)}>
            <span>Read on</span><span className="arrow">›</span>
          </button>
          <button className="menu-item" onClick={() => onNavigate("/how-it-works")}>
            <span>{COPY.howItWorks}</span><span className="arrow">›</span>
          </button>
          <button className="menu-item" onClick={() => onNavigate("/credits")}>
            <span>{COPY.credits}</span><span className="arrow">›</span>
          </button>
          <button className="menu-item" onClick={() => onNavigate("/privacy")}>
            <span>{COPY.privacy}</span><span className="arrow">›</span>
          </button>
          <button className="menu-item" onClick={() => onNavigate("/")}>
            <span>{COPY.shelf}</span><span className="arrow">›</span>
          </button>
        </div>
        <p className="privacy-line" data-testid="menu-privacy-sentence">{PRIVACY_SENTENCE}</p>
      </div>
    </div>
  );
}
