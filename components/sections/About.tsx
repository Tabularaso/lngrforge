import SectionTitle from "@/components/ui/SectionTitle";
export default function About() {
  return (
    <section id="about" className="section about-section" tabIndex={-1} aria-labelledby="about-title">
          <div className="container about-grid"><div><SectionTitle number="04" label="DAS STUDIO / DIE HALTUNG" /><h2 id="about-title">Von der Idee<br />zur Form.<br /><span className="muted">Mit Sorgfalt gemacht.</span></h2></div><div className="about-copy"><p className="large-copy">LNGR-Forge macht aus individuellen Ideen digitale Modelle und physische 3D-Drucke.</p><p>Der Modelsmith hilft dabei, Anforderungen verständlich festzuhalten. Jede Anfrage wird persönlich geprüft; gefertigt wird erst nach einem abgestimmten Angebot.</p><dl className="values"><div><dt>Klarheit.</dt><dd>Ein verständliches Konzept vor der Umsetzung.</dd></div><div><dt>Sorgfalt.</dt><dd>Die Details sind Teil des Ganzen.</dd></div><div><dt>Ehrlichkeit.</dt><dd>Nur zeigen und zusagen, was tatsächlich da ist.</dd></div></dl></div></div>
    </section>
  );
}
