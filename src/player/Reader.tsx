import type { ReactNode } from "react";
import type { StorySegment } from "../shared/contracts";

export type StoryLinesProps = {
  segments: StorySegment[];
  mode?: "play" | "narration";
  current: number;
  activeWord: number;
  showMeaning: boolean;
  readerRole: string;
  awaitingTurn: boolean;
  onPick: (index: number) => void;
  onMeaningClick?: () => void;
  spokenHeard?: { tokens: string[]; matched: Set<number> } | null;
};

function lineWords(segment: StorySegment, activeWord: number, isCurrent: boolean): ReactNode {
  const chars = Array.from(segment.text);
  if (!segment.words.length) {
    const wholeActive = isCurrent && activeWord >= 0;
    return <span className={`word whole${wholeActive ? " active" : ""}`} data-word="0" data-active={wholeActive ? "true" : undefined}>{segment.text}</span>;
  }
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const word of segment.words) {
    if (word.charStart > cursor) parts.push(<span key={`gap-${word.i}`}>{chars.slice(cursor, word.charStart).join("")}</span>);
    const text = chars.slice(word.charStart, word.charEnd).join("");
    const active = isCurrent && word.i === activeWord;
    parts.push(
      <span key={`w-${word.i}`} className={`word${active ? " active" : ""}`} data-word={word.i} data-active={active ? "true" : undefined}>
        {text}
      </span>,
    );
    cursor = word.charEnd;
  }
  if (cursor < chars.length) parts.push(<span key="tail">{chars.slice(cursor).join("")}</span>);
  return parts;
}

export function StoryLines(props: StoryLinesProps) {
  const { segments, current, activeWord, showMeaning, readerRole, awaitingTurn, onPick, onMeaningClick, spokenHeard, mode = "play" } = props;
  if (!segments.length) return <div className="lines" role="group" aria-label="Story lines" />;
  const prev = current > 0 ? segments[current - 1] : null;
  const cur = segments[current] ?? segments[0];
  const next = current + 1 < segments.length ? segments[current + 1] : null;
  const curIsReader = mode === "play" && !!(cur.isReader || cur.speaker === readerRole);
  const curLen = Array.from(cur.text).length;
  const sizeClass = curLen > 120 ? " very-long" : curLen > 70 ? " long" : "";
  const dimsClickable = curLen <= 70;
  const showDims = curLen <= 70;

  const renderDim = (segment: StorySegment, visibleIndex: number, side: "prev" | "next") => (
    <div
      key={`dim-${side}-${visibleIndex}`}
      className={`line ${side === "prev" ? "past" : "next"} dim${dimsClickable ? "" : " readonly"}`}
      data-line={visibleIndex}
      data-speaker={segment.speaker}
      data-testid={`line-${visibleIndex}`}
      onClick={dimsClickable ? () => onPick(visibleIndex) : undefined}
      role={dimsClickable ? "button" : undefined}
      tabIndex={dimsClickable ? 0 : undefined}
      onKeyDown={dimsClickable ? (e) => { if (e.key === "Enter" || e.key === " ") onPick(visibleIndex); } : undefined}
    >
      <span className="line-text">{segment.text}</span>
    </div>
  );

  return (
    <div className="lines stage-lines" role="group" aria-label="Story lines">
      {showDims && prev && renderDim(prev, current - 1, "prev")}
      <div
        key={`cur-${current}`}
        className={`line current${curIsReader ? " reader-line" : ""}${sizeClass}`}
        data-line={current}
        data-speaker={cur.speaker}
        data-testid={`line-${current}`}
      >
        <span className="speaker-tag">{cur.speaker}{curIsReader ? " · you" : ""}</span>
        <span className="line-text" onClick={() => onPick(current)}>{lineWords(cur, activeWord, true)}</span>
        {showMeaning && cur.meaning && (
          <span className="meaning" data-testid="meaning-panel" onClick={(e) => { e.stopPropagation(); onMeaningClick?.(); }}>{cur.meaning}</span>
        )}
        {curIsReader && awaitingTurn && <span className="turn-flag" data-testid="your-turn-flag">Your turn</span>}
        {spokenHeard && (
          <span className="heard-card" data-testid="heard-words" aria-live="polite">
            <span className="heard-label">Heard</span>
            {spokenHeard.tokens.map((token, i) => (
              <span key={i} className={`heard-word${spokenHeard.matched.has(i) ? " matched" : ""}`}>{token}{i < spokenHeard.tokens.length - 1 ? " " : ""}</span>
            ))}
          </span>
        )}
      </div>
      {showDims && next && renderDim(next, current + 1, "next")}
    </div>
  );
}
