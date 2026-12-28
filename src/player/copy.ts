// Product copy lives here. Reading-flow screens import only from this module.
export const PRIVACY_SENTENCE =
  "When you read aloud, that line is sent to Sarvam to check the words. We don't keep it. The recording for your performance stays in this tab.";

export const ANSWER_PRIVACY = "An answer in your own words is sent to Sarvam to check what it means. We don't keep it.";

export const PROVIDER_LINE = "Voices, listening and reading by Sarvam AI";

export const PRODUCTS = [
  { name: "Vision", does: "reads your page" },
  { name: "105B", does: "works out who says each line" },
  { name: "Bulbul", does: "gives each character a voice" },
  { name: "Saaras", does: "hears you read and times the words" },
  { name: "Dictate", does: "tidies a spoken answer" },
  { name: "Prism", does: "judges what your answer means" },
  { name: "Mayura", does: "writes the English meanings" },
] as const;

export const PRODUCT_NAMES = PRODUCTS.map((product) => product.name);



export const BANNED_READING_COPY = [
  "credit",
  "Step two",
  "writes nothing",
  "1 → 3 → 7",
  "Numbers are real",
  "3 controls",
  "hi-IN",
  "402",
] as const;

export const CAST_NOTE = "Casting may be wrong — tap a line to change who says it.";

export const COPY = {
  providerLabel: "Voices, listening and reading by Sarvam AI",
  providerLine: "Voices, listening and reading by Sarvam AI",
  appTitle: "Kirdaar",
  tagline: "You're in the book.",
  enterPlay: "Enter the play",
  morePlays: "More plays",
  ownPageTitle: "Your own page",
  ownPageBlurb: "Photograph a story page and hear it as a play.",
  ownPageButton: "Photograph a page",
  ownPagePrivacy: "Your photo is read once and not kept.",
  howItWorks: "How it works",
  credits: "Credits",
  privacy: "Privacy",
  shelf: "Shelf",
  storyNotFound: "We can't find that story. Pick one from the shelf.",
  storyNotLoaded: "The story didn't load. Please try again.",
  ownPageGone: "Your own page stays only in the tab where you made it. Photograph it again to hear it.",
  yourTurn: "Your turn",
  readAloud: "Read aloud",
  hearing: "Listening…",
  checking: "Checking…",
  openingMic: "Opening the microphone…",
  hearFirst: "Hear it first",
  tapContinue: "Tap to continue",
  cheerAdvance: "You read it — the play moves on.",
  holdHelp: "Try the line once more, or tap to continue.",
  performanceTitle: "Your performance",
  hearMine: "▶ Hear yourself",
  hearLast: "▶ My last line",
  stopMine: "■ Stop",
  watchMine: "Watch & save",
  myTurn: "My turn",
  finish: "Finish",
  watchAgain: "Watch it again",
  actAgain: "Read it again",
  backToScene: "Back to the play",
  saveMine: "↓ Save my play",
  shareMine: "Share",
  savePreparing: "Putting your play together…",
  saveDone: "Saved to your downloads, with your voice in it.",
  saveShareReady: "Your play is ready. Tap Share once more.",
  saveMissed: "Saved, but one of your lines would not copy, so the cast voice reads it.",
  saveFailed: "We couldn't save it this time. Please try again.",
  keepNote: "gone when this tab closes, unless you save it",
  readOn: "Read on",
  applause: "Applause!",
  backToPlays: "Back to the plays",
  uploadTitle: "Your page, cast and voiced",
  pagesUsedUp: "You have used all your pages for today. New ones open at midnight, India time. The bundled plays are still here.",
  uploadDayNote: "Three pages a day · ten Indian languages · camera or file.",
};
