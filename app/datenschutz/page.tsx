import type { Metadata } from "next";
import LegalPage from "@/components/layout/LegalPage";

export const metadata: Metadata = {
  title: "Datenschutz - Vorabversion",
  description: "Vorläufige Datenschutzhinweise für die LNGR-FORGE Model Forge.",
  robots: { index: false, follow: false },
};

export default function Datenschutz() {
  return (
    <LegalPage title="Datenschutz – Vorabversion">
      <h2>Diese Datenschutzhinweise sind noch nicht produktionsreif.</h2>
      <p>Verantwortliche Stelle und vollständige Kontaktangaben müssen vor dem öffentlichen Start ergänzt werden. Hostinganbieter, Auftragsverarbeitung, technische Protokolle, Speicherdauer und Betroffenenrechte sind für die konkrete Bereitstellung noch zu vervollständigen.</p>
      <h2>Modellanfragen</h2>
      <p>Wenn du das Anfrageformular absendest, werden deine Beschreibung, Lieferwunsch, optionale Größenangabe, Name, E-Mail-Adresse und gegebenenfalls Referenzbilder an den Website-Server übertragen. Die Bilder werden im Browser verkleinert und als JPG angehängt. Der Server leitet die Angaben über eine authentifizierte SMTP-Verbindung an hello@lngr-forge.de weiter. Die Erfolgsmeldung erscheint erst, wenn der Mailserver die Nachricht angenommen hat.</p>
      <p>Der Website-Code legt die Anfrage nicht in einer Kundendatenbank ab. Die Daten werden während der Verarbeitung vorübergehend im Arbeitsspeicher gehalten. Nach der Zustellung liegt die E-Mail im Geschäftspostfach und wird dort nach den betrieblichen und gesetzlichen Vorgaben behandelt. Hosting- und E-Mail-Anbieter können im Rahmen ihrer Dienste weitere technische Daten verarbeiten; deren konkrete Bedingungen und Löschfristen müssen vor dem Start geprüft und hier benannt werden.</p>
      <p>Die Vorschau verwendet notwendige technische Verarbeitung für den Versand. Angaben zu Verantwortlichkeit, Rechtsgrundlage, Empfängern, Speicherdauer, Widerruf, Auskunft, Löschung und Beschwerderecht müssen vor einer produktiven Nutzung vollständig und rechtlich geprüft ergänzt werden.</p>
      <h2>Music-Forge-Anfragen</h2>
      <p>Bei einer Music-Forge-Anfrage werden Name, E-Mail-Adresse, Songbriefing und optionale regelbasierte Text- und Stilentwürfe an den Website-Server übermittelt und nach Annahme durch den Mailserver an hello@lngr-forge.de weitergeleitet. Es erfolgt keine automatische Übermittlung an ACE Music und keine KI-Generierung. Die Anfrage wird im Website-Code nicht in einer Kundendatenbank gespeichert; die E-Mail liegt nach Zustellung im Geschäftspostfach und wird dort bearbeitet.</p>
      <p><strong>Diese Vorabversion ersetzt keine vollständigen Datenschutzhinweise. Bitte nutze die Vorschau nicht für echte Kundenanfragen.</strong></p>
    </LegalPage>
  );
}
