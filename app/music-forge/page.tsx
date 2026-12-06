import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { musicSamples } from "@/lib/site";
import "./music-forge.css";

export const metadata: Metadata = { title: "Music Forge – Individuelle Songs von LNGR-FORGE", description: "Persönlich produzierte Songs für Geschenke, Hochzeiten, Gaming-Communities und besondere Geschichten." };

const categories = [
  ["Ein Geschenk mit eigener Geschichte", "Geburtstagslieder und persönliche Songs für Menschen, die dir wichtig sind."],
  ["Ein Lied für zwei", "Hochzeits- und Liebeslieder mit euren Erinnerungen und Worten."],
  ["Eure Community. Euer Sound.", "Hymnen für Gaming-Teams, Vereine und gemeinsame Projekte."],
  ["Musik für eure Marke", "Individuelle Unternehmenssongs und Werbemusik – abgestimmt auf Anlass und Einsatz."],
];

export default function MusicForgePage() {
  return <><Navbar/><main id="main" className="music-forge-page" tabIndex={-1}>
    <section className="mf-hero"><div className="container mf-hero-inner"><p className="eyebrow">LNGR-FORGE · MUSIC FORGE</p><h1>Deine Geschichte.<br/><em>Ein Song, der bleibt.</em></h1><p>Wir verwandeln persönliche Geschichten, Ideen und besondere Anlässe in individuell produzierte Musik – mit persönlicher Beratung und Qualitätskontrolle.</p><Link className="button button-primary" href="/songsmith">Songidee mit dem Songsmith vorbereiten</Link><span className="mf-illustrative">Jede Produktion wird persönlich geprüft. Keine automatische Musikgenerierung.</span></div></section>
    <section className="section"><div className="container"><p className="eyebrow">FÜR DEINEN MOMENT</p><h2>Musik für Geschichten, die zu dir gehören.</h2><div className="mf-categories">{categories.map(([title, copy], i) => <article key={title}><span className="mf-number">0{i + 1}</span><h3>{title}</h3><p>{copy}</p></article>)}</div></div></section>
    <section className="section mf-process"><div className="container"><p className="eyebrow">VOM ERSTEN GEDANKEN ZUM FERTIGEN SONG</p><h2>Persönlich beraten. Von Hand produziert.</h2><ol><li><b>Erzähl uns deine Idee.</b><span>Der Songsmith hilft dir, Anlass, Geschichte und Klangwünsche zu sammeln.</span></li><li><b>Prüfe dein Briefing.</b><span>Du kannst Angaben und optionale Textentwürfe selbst bearbeiten.</span></li><li><b>Wir prüfen Machbarkeit und Angebot.</b><span>Der Betreiber meldet sich persönlich. Es entsteht noch keine verbindliche Bestellung.</span></li><li><b>Dein Song wird produziert.</b><span>Nach persönlicher Abstimmung erfolgt die manuelle Produktion und Qualitätskontrolle.</span></li></ol></div></section>
    <section className="section mf-samples"><div className="container"><p className="eyebrow">HÖRPROBEN</p><h2>Ein Gefühl für verschiedene Klangwelten.</h2>{musicSamples.length ? <div className="mf-sample-list">{musicSamples.map((sample) => <article key={sample.id}><h3>{sample.title}</h3><p>{sample.genre} · {sample.description}</p><audio controls preload="none" src={sample.src}/></article>)}</div> : <p>Freigegebene Hörproben werden hier ergänzt, sobald veröffentlichbare Aufnahmen vorliegen. Wir zeigen keine erfundenen Kundenreferenzen oder nicht lizenzierten Musikstücke.</p>}</div></section>
    <section className="section mf-terms"><div className="container"><h2>Produktion und Nutzungsrechte</h2><p>Die Musik wird mit ACE Music produziert. Während eines aktiven kostenpflichtigen Abonnements ist der Verkauf individuell produzierter Songs und die Weitergabe kommerzieller Nutzungsrechte an Kunden schriftlich bestätigt. Ein eigener ACE-Account ist für Kunden nicht erforderlich; die bestätigte Erlaubnis bleibt nach Ende des Abonnements bestehen. Urheberrechtsschutz und Exklusivität werden nicht garantiert.</p><p>Mit aktivierter KI-Funktion berät dich der Songsmith im Dialog und erstellt bearbeitbare Briefing- und Songentwürfe. Bis die Funktion freigeschaltet ist, bleibt der regelbasierte Demo-Modus aktiv. ACE Music wird nicht automatisch aufgerufen; die Produktion übernimmt der Betreiber.</p><Link className="button button-primary" href="/songsmith">Deine Songidee besprechen</Link></div></section>
  </main><Footer/></>;
}
