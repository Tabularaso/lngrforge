import SectionTitle from "@/components/ui/SectionTitle";

export default function MusicForge() {
  return (
    <section id="music" className="section music-section" tabIndex={-1} aria-labelledby="music-title">
      <div className="container">
        <SectionTitle number="02" label="THE SONGSMITH / COMING SOON" />
        <div className="music-intro">
          <h2 id="music-title">The Songsmith<br /><span>kommt bald.</span></h2>
          <p>Ein zukünftiger KI-gestützter Musikberater führt dich im natürlichen Gespräch durch die Entstehung deines individuellen Songs. Bis zur kommerziellen Freigabe bleiben Songsmith-Anfragen und Generierung deaktiviert.</p>
        </div>
      </div>
    </section>
  );
}
