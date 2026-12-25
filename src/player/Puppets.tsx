import type { SpeakerKind } from "../shared/contracts";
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

/** Names on a photographed page are new, so words inside the name pick a fitting puppet. */
const ROLE_HINTS: Array<[RegExp, string]> = [
  [/दुकानदार|दूकानदार|व्यापारी|দোকানদার|দোকানি|கடைக்கார|வணிக|shopkeeper|seller|merchant/i, "shopkeeper"],
  [/दादी|नानी|बुढ़िया|ঠাকুমা|দিদিমা|বুড়ি|பாட்டி|கிழவி|grandm|old woman/i, "amina"],
  [/माँ|मां|अम्मा|माता|মা$|அம்மா|தாய்|mother/i, "mother"],
  [/पिता|बाप|बाबू|বাবা|পিতা|அப்பா|தந்தை|father/i, "father"],
  [/राजकुमारी|रानी|রাজকন্যা|রানি|இளவரசி|ராணி|princess|queen/i, "ilavarasi"],
  [/राजा|राजकुमार|सिपाही|রাজা|রাজপুত্র|ராஜா|இளவரசர்|வீரன்|king|prince|soldier/i, "vandiyathevan"],
  [/लड़की|बेटी|মেয়ে|খুকি|சிறுமி|மகள்|girl|daughter/i, "mini"],
];
const KIND_FIGURES: Record<SpeakerKind, string[]> = {
  boy: ["hamid", "mohsin", "mahmud", "sammi"], girl: ["mini", "ilavarasi"],
  man: ["father", "rahmat", "vandiyathevan"], woman: ["mother", "ilavarasi", "amina"],
  old_man: ["azhwarkadiyan", "rahmat"], old_woman: ["amina", "mother"],
};
const SPARE_FIGURES = ["hamid", "mother", "mohsin", "father", "mini", "rahmat", "mahmud", "ilavarasi", "sammi"];

function pickFigure(speaker: string, used: Set<string>, kind?: SpeakerKind): string {
  const hint = ROLE_HINTS.find(([words]) => words.test(speaker))?.[1];
  const shopkeeper = hint === "shopkeeper" && (!kind || kind === "man" || kind === "old_man") ? hint : undefined;
  const wanted = [figureForSpeaker(speaker), shopkeeper, ...(kind ? KIND_FIGURES[kind] : [hint])];
  return wanted.find((f): f is string => !!f && !used.has(f)) ?? SPARE_FIGURES.find((f) => !used.has(f)) ?? "hamid";
}

export type StageFigure = { speaker: string; figure: string; label: string; isReader: boolean };

export function figuresForSpeakers(speakers: string[], readerRole: string, kinds: Record<string, SpeakerKind> = {}): StageFigure[] {
  const out: StageFigure[] = [];
  const seen = new Set<string>();
  const used = new Set<string>();
  const ordered = [readerRole, ...speakers];
  for (const speaker of ordered) {
    if (seen.has(speaker) || speaker === "narrator") continue;
    const figure = pickFigure(speaker, used, kinds[speaker]);
    used.add(figure);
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
