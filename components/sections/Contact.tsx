import Link from "next/link";
import SectionTitle from "@/components/ui/SectionTitle";
import Arrow from "@/components/ui/Arrow";
import { site } from "@/lib/site";

export default function Contact() {
  return (
    <section id="contact" className="section contact-section" tabIndex={-1} aria-labelledby="contact-title">
      <div className="container">
        <SectionTitle number="05" label="MODEL FORGE / DEIN NÄCHSTER SCHRITT" />
        <div className="contact-grid">
          <div>
            <h2 id="contact-title">Deine Idee.<br /><span>Dein Modell.</span></h2>
            <p className="contact-intro">Sammle die Details mit dem Modelsmith und sende dein Briefing selbst per E-Mail. Die Umsetzung und jedes Angebot stimmen wir persönlich mit dir ab.</p>
            <Link className="button button-primary" href="/3d-forge#modelsmith">Briefing starten <Arrow diagonal /></Link>
          </div>
          <div className="contact-panel">
            <p className="eyebrow">PERSÖNLICH GEPRÜFT</p>
            <h3>So geht es nach deiner Anfrage weiter.</h3>
            <ol className="briefing-list">
              <li><span>01</span><div><strong>Machbarkeit prüfen</strong><p>Wir sichten Idee, Referenzen, Größe und Lieferform.</p></div></li>
              <li><span>02</span><div><strong>Angebot abstimmen</strong><p>Preis, Zeitrahmen und Nutzungsrechte klären wir vor dem Auftrag.</p></div></li>
              <li><span>03</span><div><strong>Manuell umsetzen</strong><p>Nach deiner Annahme wird das Modell erstellt und geprüft.</p></div></li>
            </ol>
            {site.contact && <a className="text-link" href={`mailto:${site.contact.email}?subject=Unverbindliche%203D-Anfrage`}>Direkt an {site.contact.email} schreiben <Arrow diagonal /></a>}
          </div>
        </div>
      </div>
    </section>
  );
}
