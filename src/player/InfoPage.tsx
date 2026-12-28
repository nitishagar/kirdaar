import { COPY, PRIVACY_SENTENCE, PRODUCTS } from "./copy";

const SOURCES = [
  { id: "idgah", title: "ईदगाह", author: "प्रेमचंद (Premchand, d. 1936)", work: "ईदगाह (Idgah)", url: "https://hi.wikisource.org/wiki/प्रेमचंद_की_सर्वश्रेष्ठ_कहानियां/ईदगाह" },
  { id: "kabuliwala", title: "কাবুলিওয়ালা", author: "রবীন্দ্রনাথ ঠাকুর (Rabindranath Tagore, d. 1941)", work: "গল্পগুচ্ছ (প্রথম খণ্ড)/কাবুলিওয়ালা", url: "https://bn.wikisource.org/wiki/গল্পগুচ্ছ_(প্রথম_খণ্ড)/কাবুলিওয়ালা" },
  { id: "kalki", title: "பொன்னியின் செல்வன்", author: "கல்கி (Kalki, d. 1954)", work: "பொன்னியின் செல்வன் — கொலை வாள், அத்தியாயம் 22", url: "https://ta.wikisource.org/wiki/பொன்னியின்_செல்வன்/கொலை_வாள்/அது_என்ன_சத்தம்%3F" },
];

export function InfoPage({ kind, navigate }: { kind: "credits" | "privacy" | "how-it-works"; navigate: (to: string) => void }) {
  return (
    <div className="phone-shell info-page" data-testid={`info-${kind}`}>
      <header className="topbar">
        <button className="toplink" onClick={() => navigate("/")}>← {COPY.shelf}</button>
        <div className="brand small-brand">{kind === "credits" ? COPY.credits : kind === "privacy" ? COPY.privacy : COPY.howItWorks}</div>
        <span className="top-spacer" />
      </header>
      <main className="info-main">
        {kind === "credits" && (
          <>
            <p className="eyebrow">Credits &amp; licences</p>
            <h1>The stories belong to everyone.</h1>
            <p className="lead">All three bundled plays are public-domain works in India. Each one names its author, work, exact source page and licence. The text is shown exactly as the source page; the stage never rewrites it.</p>
            {SOURCES.map((s) => (
              <section key={s.id} className="credit-block" data-testid={`credit-${s.id}`}>
                <h2>{s.title}</h2>
                <dl>
                  <div><dt>Author</dt><dd>{s.author}</dd></div>
                  <div><dt>Work</dt><dd>{s.work}</dd></div>
                  <div><dt>Source</dt><dd><a href={s.url} target="_blank" rel="noreferrer noopener">{s.url}</a></dd></div>
                  <div><dt>Licence</dt><dd>Public domain in India; Wikisource page CC BY-SA. {s.id === "kabuliwala" ? "Two Wikisource slips (opening quote, হাঁতি chandrabindu) were corrected against the scanned pages 190/191 of গল্পগুচ্ছ (প্রথম খণ্ড)." : ""}</dd></div>
                </dl>
              </section>
            ))}
            <section className="credit-block">
              <h2>Art, fonts and voices</h2>
              <p>Shadow puppets are original SVGs drawn from scratch for this project. Fonts are Fraunces (SIL OFL) and Noto for ten Indian scripts and languages (SIL OFL). {COPY.providerLabel}.</p>
              <p>Code is MIT licensed. Story texts remain public domain; Wikisource page text is CC BY-SA and credited above.</p>
            </section>
          </>
        )}
        {kind === "privacy" && (
          <>
            <p className="eyebrow">Privacy, plainly</p>
            <h1>Your voice is heard, not kept.</h1>
            <p className="lead">Kirdaar has no accounts, no ads and no third-party analytics. You can use the bundled plays with no microphone and no upload at all.</p>
            <section className="credit-block">
              <h2>Reading aloud</h2>
              <p data-testid="privacy-sentence">{PRIVACY_SENTENCE}</p>
              <p>Your line is sent to Sarvam AI only to check the words. The recording is held in this tab&rsquo;s memory for the performance replay and is gone when the tab closes or you leave the story. If you save or share your play, the file is made on your device and is not sent to us. Only pages you choose to open are kept.</p>
            </section>
            <section className="credit-block">
              <h2>What is stored</h2>
              <ul>
                <li>An anonymous first-party cookie with a random profile id, so reading progress and recall dates survive a reload.</li>
                <li>Reading progress: story id, level, lines read aloud, words read, pages read and completion.</li>
                <li>Recall schedule: question id, due date, interval and ease.</li>
                <li>For a photographed page: its text, meanings, timings and synthesized audio are cached in Cloudflare KV and D1 for up to 7 days and then purged. The raw photo is never stored after the request completes. A copy of the page text, meanings and audio URLs for that page stays in this tab&rsquo;s session memory until the tab closes.</li>
              </ul>
            </section>
            <section className="credit-block">
              <h2>What is never stored</h2>
              <ul>
                <li>Raw microphone recordings beyond the current tab, or any table column holding audio or a photo.</li>
                <li>No name, email, phone number or advertising identifier.</li>
                <li>No tracking across sites, no ads, no analytics.</li>
              </ul>
            </section>
            <section className="credit-block">
              <h2>Who processes a request</h2>
              <p>When you use a live feature, the text, image or audio goes to Sarvam AI to do that job (reading a page, finding speakers, translating, speaking and listening) and the result comes back through our Cloudflare Worker. Bundled plays make no Sarvam requests. A server-side budget caps daily and total live spend.</p>
              <p>Children can use Kirdaar with a parent or teacher; because there are no accounts and no personal details, we hold no information about a child. The read-aloud notice appears before the microphone starts.</p>
            </section>
          </>
        )}
        {kind === "how-it-works" && (
          <>
            <p className="eyebrow">How it works</p>
            <h1>A page becomes a small stage.</h1>
            <p className="lead">Kirdaar turns a public-domain story or a page you photograph into a voiced play, with your own lines waiting for you.</p>
            <section className="credit-block" data-testid="products">
              <h2>The Sarvam AI tools</h2>
              <ul className="product-list">
                {PRODUCTS.map(({ name, does }) => (
                  <li key={name} data-testid={`product-${name}`}><strong>{name}</strong><span>{does}</span></li>
                ))}
              </ul>
            </section>
            <section className="credit-block">
              <h2>What we keep</h2>
              <p>Bundled plays are pre-voiced and never call the provider while you play. A photographed page is read once; its text, meanings, timings and audio are kept for up to 7 days. A read-aloud line is checked and not kept; the recording for your performance stays in this tab unless you save it. No accounts, no ads, no tracking.</p>
              <p>{PRIVACY_SENTENCE}</p>
              <p>{COPY.providerLine}</p>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
