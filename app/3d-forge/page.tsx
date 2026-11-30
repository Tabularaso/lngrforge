import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Modelsmith from "@/components/model-forge/Modelsmith";
import Arrow from "@/components/ui/Arrow";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "3D Forge - The Modelsmith",
  description: "Ein interaktives Briefing f�r individuelle 3D-Modelle und Druckobjekte. Technische Machbarkeit und Angebot werden pers�nlich gepr�ft.",
  robots: { index: false, follow: false },
};

const services = [
  { number: "01", title: "Digitale Modelle", body: "Figuren, Charaktere, B�sten, Miniaturen und kreative Konzeptmodelle.", detail: "Gew�nschte Ausgabeformate: STL � OBJ � GLB" },
  { number: "02", title: "Physische Drucke", body: "Individuelle Figuren, Dekorationen, Geschenke und Erinnerungsst�cke.", detail: "Gr��e, Material, Farbe und St�ckzahl auf Anfrage" },
  { number: "03", title: "Dein Einsatzbereich", body: "Hobbyprojekte und kreative kommerzielle Anwendungen - mit passender Rechtekl�rung.", detail: "Umfang und Nutzungsrechte werden im Angebot vereinbart" },
];

export default function ModelForgePage() {
  return <>
    <Navbar />
    <main id="main" tabIndex={-1} className={styles.main}>
      <header className={styles.hero}>
        <div className="container">
          <div className={styles.breadcrumb}><Link href="/#services">LNGR-FORGE</Link><span>/</span><span>3D FORGE</span></div>
          <p className={styles.eyebrow}><span /> 3D DESIGN � DIGITALE MODELLE � 3D-DRUCK</p>
          <div className={styles.heroGrid}>
            <div><h1>Eine Idee.<br /><span>Eine neue Form.</span></h1><p className={styles.lead}>Vom ersten Gedanken zum individuellen 3D-Modell. Beschreib deinen Auftrag dem Modelsmith - Schritt f�r Schritt, ohne Preisversprechen und ohne automatischen Versand.</p><a className="button button-primary" href="#modelsmith">Briefing beginnen <Arrow diagonal /></a></div>
            <div className={styles.heroObject} aria-hidden="true"><div className={styles.orbit} /><div className={styles.objectCore}><span>F</span></div><i className={styles.coordinateOne}>X � 00.3</i><i className={styles.coordinateTwo}>FORM / 01</i><i className={styles.coordinateThree}>MODEL FORGE</i></div>
          </div>
          <div className={styles.heroFoot}><span className="mono">ANFRAGE ZUR INDIVIDUELLEN PR�FUNG</span><span className="mono">NOCH KEIN SHOP � KEIN FESTPREIS</span></div>
        </div>
      </header>

      <section className={styles.serviceSection} aria-labelledby="service-title">
        <div className="container">
          <div className={styles.sectionIntro}><p className={styles.eyebrow}><span /> DAS KANN AUS DEINER IDEE WERDEN</p><h2 id="service-title">Digital gedacht.<br /><span>Handwerklich gepr�ft.</span></h2><p>W�hle die gew�nschte Lieferform im Briefing. Wir best�tigen erst nach pers�nlicher Pr�fung, was sich technisch umsetzen l�sst.</p></div>
          <div className={styles.serviceGrid}>{services.map((service) => <article className={styles.serviceCard} key={service.number}><span className={styles.serviceNumber}>{service.number} <i> / 03</i></span><div className={styles.serviceIcon} aria-hidden="true">{service.number === "01" ? "?" : service.number === "02" ? "?" : "?"}</div><h3>{service.title}</h3><p>{service.body}</p><small>{service.detail}</small></article>)}</div>
          <p className={styles.safetyNote}><span aria-hidden="true">?</span> Keine pauschale Zusage f�r Druckbarkeit, Belastbarkeit, Lebensmittelkontakt, medizinische Eignung oder sicherheitskritische Verwendung.</p>
        </div>
      </section>

      <section id="modelsmith" className={styles.forgeSection} aria-labelledby="forge-title">
        <div className="container">
          <div className={styles.forgeHeading}><div><p className={styles.eyebrow}><span /> THE MODELSMITH</p><h2 id="forge-title">Gib deiner Idee<br /><span>eine klare Gestalt.</span></h2></div><p>Die Angaben kannst du unverbindlich als Entwurf herunterladen. Das Briefing wird nicht an LNGR-FORGE �bermittelt.</p></div>
          <Modelsmith />
        </div>
      </section>

      <section className={styles.processSection} aria-labelledby="process-title"><div className="container"><p className={styles.eyebrow}><span /> VOM BRIEFING ZUR LIEFERUNG</p><h2 id="process-title">Jeder Schritt<br /><span>mit klarer Pr�fung.</span></h2><ol className={styles.processGrid}>{[["01", "Briefing", "Du sammelst die Eckdaten und l�dst eine lokale Zusammenfassung herunter."], ["02", "Machbarkeit", "Der Betreiber pr�ft Aufwand, Material, Gr��e und die gew�nschte Verwendung."], ["03", "Angebot", "Du erh�ltst ein individuelles Angebot. Preise sind hier noch nicht festgelegt."], ["04", "Fertigung", "Nach Annahme wird das Modell manuell erstellt, gepr�ft und vereinbarungsgem�� geliefert."]].map(([number, title, copy]) => <li key={number}><span className={styles.processNumber}>{number}</span><h3>{title}</h3><p>{copy}</p></li>)}</ol><p className={styles.processFoot}>Der Download auf dieser Seite ist nur ein lokaler Entwurf - keine Anfragebest�tigung und kein Vertrag.</p></div></section>
      <section className={styles.contactSection}><div className="container"><div><p className={styles.eyebrow}><span /> DER N�CHSTE SCHRITT</p><h2>Erst pr�fen.<br /><span>Dann schmieden.</span></h2></div><p>Ein sicherer Auftragseingang und eine verifizierte Gesch�ftskontaktadresse sind noch nicht eingerichtet. Bis dahin dient der Modelsmith als Briefing-Vorschau.</p><Link className={styles.backLink} href="/#services">Zur LNGR-FORGE-�bersicht <Arrow diagonal /></Link></div></section>
    </main>
    <Footer />
  </>;
}

