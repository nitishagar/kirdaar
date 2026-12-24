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

const SPEAKER_FIGURES: Record<string, string> = {
  "हामिद": "hamid",
  "अमीना": "amina",
  "दुकानदार": "shopkeeper",
  "मोहसिन": "mohsin",
  "महमूद": "mahmud",
  "सम्मी": "sammi",
  "মিনি": "mini",
  "মা": "mother",
  "কাবুলিওয়ালা": "rahmat",
  "রহমত": "rahmat",
  "বাবা": "father",
  "வந்தியத்தேவன்": "vandiyathevan",
  "இளவரசி": "ilavarasi",
  "குந்தவை": "ilavarasi",
  "ஆழ்வார்க்கடியான்": "azhwarkadiyan",
};

export function figureForSpeaker(speaker: string): string | null {
  if (speaker === "narrator") return null;
  return SPEAKER_FIGURES[speaker] ?? null;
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
