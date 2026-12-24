import amina from "../assets/puppets/amina.svg?raw";
import azhwarkadiyan from "../assets/puppets/azhwarkadiyan.svg?raw";
import father from "../assets/puppets/father.svg?raw";
import hamid from "../assets/puppets/hamid.svg?raw";
import ilavarasi from "../assets/puppets/ilavarasi.svg?raw";
import mahmud from "../assets/puppets/mahmud.svg?raw";
import mini from "../assets/puppets/mini.svg?raw";
import mohsin from "../assets/puppets/mohsin.svg?raw";
import mother from "../assets/puppets/mother.svg?raw";
import rahmat from "../assets/puppets/rahmat.svg?raw";
import sammi from "../assets/puppets/sammi.svg?raw";
import shopkeeper from "../assets/puppets/shopkeeper.svg?raw";
import vandiyathevan from "../assets/puppets/vandiyathevan.svg?raw";

const FIGURES: Record<string, string> = {
  amina, azhwarkadiyan, father, hamid, ilavarasi, mahmud, mini, mohsin, mother, rahmat, sammi, shopkeeper, vandiyathevan,
};

const SPEAKER_TO_FIGURE: Array<[RegExp, string]> = [
  [/हामिद|hamid/i, "hamid"],
  [/अमीना|amina/i, "amina"],
  [/दुकानदार|shopkeeper/i, "shopkeeper"],
  [/मोहसिन|mohsin/i, "mohsin"],
  [/महमूद|mahmud/i, "mahmud"],
  [/सम्मी|sammi/i, "sammi"],
  [/মিনি|mini/i, "mini"],
  [/মা\b|mother/i, "mother"],
  [/কাবুলিওয়ালা|রহমত|rahmat/i, "rahmat"],
  [/বাবা|father/i, "father"],
  [/வந்தியத்தேவன்|vandiyathevan/i, "vandiyathevan"],
  [/இளவரசி|குந்தவை|ilavarasi/i, "ilavarasi"],
  [/ஆழ்வார்க்கடியான்|azhwarkadiyan/i, "azhwarkadiyan"],
];

export function figureForSpeaker(speaker: string): string | null {
  if (speaker === "narrator") return null;
  for (const [pattern, id] of SPEAKER_TO_FIGURE) if (pattern.test(speaker)) return id;
  return null;
}

export type StageFigure = { speaker: string; figure: string; label: string; isReader: boolean };

export function figuresForSpeakers(speakers: string[], readerRole: string): StageFigure[] {
  const out: StageFigure[] = [];
  const seen = new Set<string>();
  const ordered = [readerRole, ...speakers];
  for (const speaker of ordered) {
    if (seen.has(speaker) || speaker === "narrator") continue;
    const figure = figureForSpeaker(speaker) ?? (out.length === 0 ? "amina" : out.length === 1 ? "shopkeeper" : "hamid");
    if (out.some((o) => o.figure === figure)) continue;
    seen.add(speaker);
    out.push({ speaker, figure, label: speaker, isReader: speaker === readerRole });
    if (out.length === 3) break;
  }
  if (!out.length) out.push({ speaker: readerRole, figure: figureForSpeaker(readerRole) ?? "hamid", label: readerRole, isReader: true });
  return out;
}

export function PuppetFigure({ figure, lit, busy }: { figure: string; lit: boolean; busy: boolean }) {
  const svg = FIGURES[figure] ?? FIGURES.hamid;
  return (
    <span
      className={`puppet-figure${lit ? " speaking" : ""}${busy ? " busy" : ""}`}
      data-figure={figure}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg.replace("<svg ", '<svg class="puppet-svg" ') }}
    />
  );
}
