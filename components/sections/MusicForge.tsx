import SectionTitle from "@/components/ui/SectionTitle";

export default function MusicForge() {
  return (
    <section id="music" className="section music-section" tabIndex={-1} aria-labelledby="music-title">
      <div className="container">
        <SectionTitle number="02" label="THE SONGSMITH / MUSIC FORGE" />
        <div className="music-intro">
          <h2 id="music-title">Deine Geschichte.<br /><span>Dein eigener Song.</span></h2>
          <p>Persönliche Songs werden von LNGR-FORGE individuell vorbereitet, manuell produziert und persönlich geprüft. Der Songsmith hilft dir, deine Idee in ein klares Briefing zu verwandeln.</p>
          <a className="button button-primary" href="/music-forge">Die Music Forge entdecken</a>
        </div>
      </div>
    </section>
  );
}
