import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Modelsmith from "@/components/model-forge/Modelsmith";
import Arrow from "@/components/ui/Arrow";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "The Modelsmith – Individuelle 3D-Manufaktur | LNGR-FORGE",
  description: "Persönliche Büsten, Erinnerungsstücke, Figuren und kreative 3D-Einzelstücke. Beschreibe deine Idee – wir prüfen sie persönlich.",
};

const categories = [
  { title: "Büsten & Porträts", copy: "Ein persönliches Abbild als Geschenk oder Erinnerung - frei interpretiert nach deinen Vorlagen.", image: "/model-forge/bust.webp", alt: "Illustrative bronzefarbene Porträtbüste auf einem Sockel in einer Schmiede" },
  { title: "Erinnerungsstücke", copy: "Urnen, Gedenkobjekte und kleine Zeichen, die eine eigene Geschichte tragen.", image: "/model-forge/urn.webp", alt: "Illustrative helle Gedenkurne mit Blattornament" },
  { title: "Figuren & Skulpturen", copy: "Fantasiefiguren, Tierporträts und besondere Objekte - individuell gedacht.", image: "/model-forge/sculpture.webp", alt: "Illustrative bronzene Fantasy-Figur auf einem Felsen" },
];

const materials = [
  ["Ein Foto", "Zeigt einen Blickwinkel. Verdeckte Seiten und Details müssen gestalterisch ergänzt werden."],
  ["Mehrere Perspektiven", "Front, Seite und Rückansicht helfen, Form und Proportionen besser einzuschätzen."],
  ["Zeichnung oder Skizze", "Ansichten, handschriftliche Notizen und grobe Maße erklären Form und besondere Details."],
  ["Eine Beschreibung", "Für freie Ideen reicht ein Text als Anfang. Wir fragen persönlich nach, falls etwas offen ist."],
];

const steps = [
  ["01", "Idee teilen", "Du erzählst uns, was du dir vorstellst, und wählst auf Wunsch Vorlagen aus."],
  ["02", "Gemeinsam klären", "Wir prüfen die Machbarkeit und besprechen offene Fragen persönlich mit dir."],
  ["03", "Angebot erhalten", "Du bekommst einen individuellen Vorschlag zu Aufwand, Preis und Lieferung."],
  ["04", "Einzelstück fertigen", "Nach deiner Annahme gestalten, fertigen und prüfen wir dein Modell."],
];

export default function ModelForgePage() {
  return <>
    <Navbar />
    <main id="main" className={styles.main}>
      <header className={styles.hero}>
        <Image src="/model-forge/forge-products.webp" alt="Illustrative Konzeptmotive: Porträtbüste, Gedenkurne und Fantasieskulptur" fill priority sizes="100vw" className={styles.heroImage} />
        <div className={styles.heroShade} />
        <div className={styles.heroContent}>
          <p className={styles.eyebrow}>THE MODELSMITH <span>·</span> INDIVIDUELLE 3D-MANUFAKTUR</p>
          <h1>Aus deiner Idee<br /><em>wird etwas Bleibendes.</em></h1>
          <p className={styles.heroCopy}>Persönliche Büsten, besondere Geschenke und eigene Figuren – von uns mit dir gedacht und als Einzelstück gestaltet.</p>
          <a className={styles.primaryCta} href="#anfrage">Dein Projekt besprechen <Arrow diagonal /></a>
          <p className={styles.illustrationTag}>ILLUSTRATIVE KONZEPTMOTIVE · KEINE KUNDENAUFTRÄGE</p>
        </div>
        <div className={styles.heroCaption}><span>MIT LIEBE ZUR FORM</span><span>DEIN WUNSCH · UNSER HANDWERK</span></div>
      </header>

      <section className={styles.categorySection} aria-labelledby="categories-title">
        <div className={styles.container}>
          <div className={styles.sectionHeading}><p className={styles.eyebrow}>WAS WIR FÜR DICH GESTALTEN</p><h2 id="categories-title">Persönliche Ideen.<br /><em>Einzigartige Formen.</em></h2><p>Jedes Projekt beginnt mit einer Geschichte. Gemeinsam finden wir heraus, welche Form zu ihr passt.</p></div>
          <div className={styles.categoryGrid}>{categories.map((item, index) => <article className={styles.categoryCard} key={item.title}>
            <div className={styles.categoryImage}><Image src={item.image} alt={item.alt} fill sizes="(max-width: 720px) 100vw, 33vw" /><span className={styles.imageLabel}>ILLUSTRATIVES BEISPIEL</span></div>
            <div className={styles.categoryText}><span className={styles.categoryIndex}>0{index + 1} / 03</span><h3>{item.title}</h3><p>{item.copy}</p></div>
          </article>)}</div>
        </div>
      </section>

      <section className={styles.portraitSection} aria-labelledby="portrait-title">
        <div className={styles.container}>
          <div className={styles.portraitCopy}><p className={styles.eyebrow}>VON DER VORLAGE ZUR FORM</p><h2 id="portrait-title">Ein Eindruck wird<br /><em>eine eigene Skulptur.</em></h2><p>Ein Foto kann der Anfang sein. Daraus entsteht kein garantierter Abdruck, sondern eine individuelle gestalterische Interpretation. Mehr Ansichten geben uns mehr Anhaltspunkte für Frisur, Gesicht und Silhouette.</p><p>Ob Büste, Figur oder Erinnerungsstück: Wir klären gemeinsam, was sich mit deinen Vorlagen sinnvoll umsetzen lässt.</p></div>
          <figure className={styles.portraitFigure}><div className={styles.portraitImage}><Image src="/model-forge/portrait-reference.webp" alt="Synthetisches Beispiel: Porträtfoto neben einer daraus inspirierten bronzefarbenen Büste" fill sizes="(max-width: 800px) 100vw, 58vw" /></div><figcaption><span>ILLUSTRATIVE VISUALISIERUNG</span><span>SYNTHETISCHES BEISPIEL · KEIN KUNDENAUFTRAG</span></figcaption></figure>
        </div>
      </section>

      <section className={styles.materialSection} aria-labelledby="materials-title">
        <div className={styles.container}>
          <div className={styles.materialIntro}><p className={styles.eyebrow}>WAS DU MITBRINGEN KANNST</p><h2 id="materials-title">Jede Vorlage<br /><em>hilft auf ihre Art.</em></h2><p>Du brauchst kein fertiges Design und keine technischen Dateien. Teile einfach, was du schon hast.</p></div>
          <div className={styles.materialList}>{materials.map(([title, copy], index) => <article key={title}><span>0{index + 1}</span><div><h3>{title}</h3><p>{copy}</p></div></article>)}</div>
        </div>
      </section>

      <section className={styles.processSection} aria-labelledby="process-title">
        <div className={styles.container}><div className={styles.sectionHeading}><p className={styles.eyebrow}>PERSÖNLICH VON ANFANG BIS ENDE</p><h2 id="process-title">Ein guter Weg<br /><em>vom Wunsch zum Werkstück.</em></h2></div>
          <ol className={styles.processGrid}>{steps.map(([number, title, copy]) => <li key={number}><span>{number}</span><h3>{title}</h3><p>{copy}</p></li>)}</ol>
        </div>
      </section>

      <section id="anfrage" className={styles.inquirySection} aria-labelledby="inquiry-title">
        <div className={styles.container}><div className={styles.inquiryHeading}><p className={styles.eyebrow}>ERZÄHL UNS DEINE IDEE</p><h2 id="inquiry-title">Lass uns etwas<br /><em>Besonderes daraus machen.</em></h2><p>Ein paar Worte und – wenn du magst – ein Bild sind ein guter Anfang. Wir prüfen dein Vorhaben persönlich und melden uns mit den nächsten Schritten.</p></div><Modelsmith /></div>
      </section>
      <div className={styles.disclaimer}><div className={styles.container}>Alle Motive auf dieser Seite sind illustrative Konzeptbilder. Sie zeigen keine abgeschlossenen Kundenaufträge. Machbarkeit, Ähnlichkeit und technische Eigenschaften werden für jedes Projekt individuell geprüft.</div></div>
      <section className={styles.contactSection}><div className={styles.container}><Link className={styles.backLink} href="/#services">Zur LNGR-FORGE-Übersicht <Arrow diagonal /></Link></div></section>
    </main>
    <Footer />
  </>;
}
