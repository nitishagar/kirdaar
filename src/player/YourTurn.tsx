import { COPY, PRIVACY_SENTENCE } from "./copy";

export type YourTurnProps = {
  busy: boolean;
  checking: boolean;
  recording: boolean;
  openingMic?: boolean;
  feedback: string;
  onReadAloud: () => void;
  onHearFirst: () => void;
  onTapContinue: () => void;
};

export function YourTurn(props: YourTurnProps) {
  const { busy, checking, recording, openingMic, feedback, onReadAloud, onHearFirst, onTapContinue } = props;
  return (
    <section className="turn-panel" data-testid="your-turn" aria-label="Your line">
      <div className="turn-head">
        <strong>{COPY.yourTurn}</strong>
        <span>{feedback || "The stage is waiting for your line."}</span>
      </div>
      <div className="turn-actions">
        <button className="btn primary block" data-testid="read-aloud" onClick={onReadAloud} disabled={busy || checking || openingMic}>
          {checking ? COPY.checking : recording ? "Stop reading" : openingMic ? COPY.openingMic : COPY.readAloud}
        </button>
        <div className="turn-row-two">
          <button className="btn ghost small" data-testid="hear-first" onClick={onHearFirst} disabled={busy || checking || recording}>
            {COPY.hearFirst}
          </button>
          <button className="btn ghost small" data-testid="tap-continue" onClick={onTapContinue} disabled={busy || checking || recording}>
            {COPY.tapContinue}
          </button>
        </div>
      </div>
      <p className="privacy-line" data-testid="privacy-sentence">{PRIVACY_SENTENCE}</p>
    </section>
  );
}
