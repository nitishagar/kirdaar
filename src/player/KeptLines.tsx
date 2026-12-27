import { COPY } from "./copy";

export type KeptLinesProps = {
  recorded: number;
  total: number;
  onThisLine: boolean;
  hearing: boolean;
  disabled: boolean;
  onHear: () => void;
  onWatch: () => void;
};

/** What the reader has recorded so far, and the two things they can do with it. */
export function KeptLines({ recorded, total, onThisLine, hearing, disabled, onHear, onWatch }: KeptLinesProps) {
  return (
    <section className="kept-lines" data-testid="kept-lines" aria-label="Your recordings">
      <p className="kept-count" data-testid="kept-count" role="status"><strong>{recorded} of {total}</strong> recorded</p>
      <button className="btn ghost small" data-testid="hear-mine" onClick={onHear} disabled={disabled}>
        {hearing ? COPY.stopMine : onThisLine ? COPY.hearMine : COPY.hearLast}
      </button>
      <button className="btn ghost small" data-testid="watch-mine" onClick={onWatch} disabled={disabled}>{COPY.watchMine}</button>
    </section>
  );
}
