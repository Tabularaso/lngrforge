import Link from "next/link";
import SectionTitle from "@/components/ui/SectionTitle";
import Arrow from "@/components/ui/Arrow";

export default function Services() {
  return (
    <section id="services" className="section services" tabIndex={-1} aria-labelledby="services-title">
      <div className="container">
        <SectionTitle number="01" label="EINE MARKE. ZWEI SCHMIEDEN." />
        <div className="section-heading"><h2 id="services-title">Deine Idee braucht<br /><span className="muted">die passende Form.</span></h2><p>LNGR-FORGE ist ein kreativer Dienstleister: Wir beraten dich persönlich und setzen passende Projekte in unserer Werkstatt um.</p></div>
        <div className="service-grid">
          <article className="service-card service-card--engineering">
            <div className="card-topline"><span className="mono">3D / 01</span><span className="status-tag">Jetzt anfragen</span></div>
            <div className="engineering-mark" aria-hidden="true"><span /><span /><span /></div>
            <p className="eyebrow">THE MODELSMITH</p><h3>Deine Idee.<br />Unsere Werkstatt.</h3>
            <p>Individuelle digitale 3D-Modelle und physische Druckprodukte – persönlich beraten, manuell auf Machbarkeit geprüft und individuell angeboten.</p>
            <Link className="text-link" href="/3d-forge">Modelsmith kennenlernen <Arrow diagonal /></Link>
          </article>
          <article className="service-card service-card--music">
            <div className="card-topline"><span className="mono">M / 02</span><span className="status-tag status-tag--quiet">Coming soon</span></div>
            <div className="sound-mark" aria-hidden="true">{[22,46,32,72,96,62,110,82,48,90,58,30,46,22].map((height,index) => <span key={index} style={{height:`${height}px`}} />)}</div>
            <p className="eyebrow">THE SONGSMITH</p><h3>Deine Geschichte.<br />Ein eigener Sound.</h3>
            <p>Ein zukünftiger KI-gestützter Musikberater, der dich im natürlichen Gespräch durch die Entstehung deines individuellen Songs begleitet. Bis zur kommerziellen Freigabe bleibt dieser Bereich geschlossen.</p>
            <span className="text-link" aria-label="The Songsmith ist noch nicht verfügbar">Songsmith kommt bald <span aria-hidden="true">↗</span></span>
          </article>
        </div>
      </div>
    </section>
  );
}
