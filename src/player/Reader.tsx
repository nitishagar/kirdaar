import type { ReactNode } from "react";
import type { StorySegment } from "../shared/contracts";

export type StoryLinesProps = {
  segments: StorySegment[];
  current: number;
  activeWord: number;
  showMeaning: boolean;
  readerRole: string;
  awaitingTurn: boolean;
  onPick: (index: number) => void;
  onMeaningClick?: () => void;
  spokenHeard?: { tokens: string[]; matched: Set<number> } | null;
};

export function StoryLines(props: StoryLinesProps) {
  const { segments, current, activeWord, showMeaning, readerRole, awaitingTurn, onPick, onMeaningClick, spokenHeard } = props;
  return (
    <div className="lines" role="group" aria-label="Story lines">
      {segments.map((segment, index) => {
        const chars = Array.from(segment.text);
        const parts: ReactNode[] = [];
        let cursor = 0;
        for (const word of segment.words) {
          if (word.charStart > cursor) parts.push(<span key={`gap-${word.i}`}>{chars.slice(cursor, word.charStart).join("")}</span>);
          const text = chars.slice(word.charStart, word.charEnd).join("");
          const active = index === current && word.i === activeWord;
          parts.push(
            <span key={`w-${word.i}`} className={`word${active ? " active" : ""}`} data-word={word.i} data-active={active ? "true" : undefined}>
              {text}
            </span>,
          );
          cursor = word.charEnd;
        }
        if (cursor < chars.length) parts.push(<span key="tail">{chars.slice(cursor).join("")}</span>);
        if (!segment.words.length) parts.push(<span key="whole" className={`word${index === current && activeWord === 0 ? " active" : ""}`} data-word="0" data-active={index === current && activeWord === 0 ? "true" : undefined}>{segment.text}</span>);
        const isReader = segment.isReader || segment.speaker === readerRole;
        const isCurrent = index === current;
        const cls = `line${isCurrent ? " current" : ""}${isReader ? " reader-line" : ""}${index < current ? " past" : ""}`;
        return (
          <div key={segment.id} className={cls} data-line={index} data-speaker={segment.speaker} data-testid={`line-${index}`} onClick={() => onPick(index)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onPick(index); }}>
            <span className="speaker-tag">{segment.speaker}{isReader ? " · you" : ""}</span>
            <span className="line-text">{parts}</span>
            {isCurrent && showMeaning && segment.meaning && <span className="meaning" data-testid="meaning-panel" onClick={(e) => { e.stopPropagation(); onMeaningClick?.(); }}>{segment.meaning}</span>}
            {isCurrent && isReader && awaitingTurn && <span className="turn-flag" data-testid="your-turn-flag">Your turn</span>}
            {isCurrent && spokenHeard && (
              <span className="heard-card" data-testid="heard-words" aria-live="polite">
                <span className="heard-label">Heard</span>
                {spokenHeard.tokens.map((token, i) => (
                  <span key={i} className={`heard-word${spokenHeard.matched.has(i) ? " matched" : ""}`}>{token}{i < spokenHeard.tokens.length - 1 ? " " : ""}</span>
                ))}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
