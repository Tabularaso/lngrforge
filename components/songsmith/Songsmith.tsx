"use client";

import { useState } from "react";
import Link from "next/link";
import ForgeScene from "./ForgeScene";
import { conversationalTurn, welcome } from "@/lib/songsmith/conversation";
import { emptyBriefing, fields, type Field, type Message, type Snapshot } from "@/lib/songsmith/schema";
import { replyWithTitleSuggestions } from "@/lib/songsmith/presentation.mjs";
import { DEFAULT_SONGSMITH_MODEL } from "@/lib/songsmith/models";

const empty = (): Snapshot => ({ briefing: emptyBriefing(), artifacts: { lyrics: "", style: "" } });

type PreviewModel = { id: string; label: string };

export default function Songsmith({ previewModels = [] }: { previewModels?: readonly PreviewModel[] }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const [history, setHistory] = useState<Message[]>([]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Field | null>("occasion");
  const [review, setReview] = useState(false);
  const [contact, setContact] = useState({ name: "", email: "" });
  const [rights, setRights] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [previewModel, setPreviewModel] = useState<string>(DEFAULT_SONGSMITH_MODEL);
  const [chatBusy, setChatBusy] = useState(false);
  const [modeNotice, setModeNotice] = useState("Regelbasierter Demo-Modus. Es wird keine KI-Anfrage gesendet.");
  const [failedAttempt, setFailedAttempt] = useState<{ action: "chat" | "generate"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function converse(action: "chat" | "generate", text: string) {
    setError("");
    setFailedAttempt(null);
    setChatBusy(true);
    try {
      let nextTurn: { snapshot: Snapshot; reply: string; nextField: Field | null; titles?: string[]; mode?: string; notice?: string; model?: string; usage?: { promptTokens: number; completionTokens: number; totalTokens: number } | null };
      if (aiConsent) {
        const response = await fetch("/api/songsmith", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...snapshot, message: text, history, nextField: pending, aiConsent, action, ...(previewModels.length ? { model: previewModel } : {}) }) });
        if (!response.ok) throw new Error("AI_UNAVAILABLE");
        const result = await response.json();
        if (result.mode === "demo") {
          setFailedAttempt({ action, text });
          setModeNotice(`${result.notice || "Die KI-Antwort konnte nicht verarbeitet werden."} Dein letzter Entwurf und Gesprächsverlauf bleiben erhalten.`);
          return;
        }
        nextTurn = result.snapshot ? result : { snapshot: { briefing: result.briefing, artifacts: result.artifacts, ...(snapshot.production ? { production: snapshot.production } : {}) }, reply: result.reply, nextField: result.nextField, titles: Array.isArray(result.titles) ? result.titles : [], mode: result.mode, notice: result.notice };
      } else nextTurn = conversationalTurn(snapshot, history, text, "de", action, pending);
      setSnapshot(nextTurn.snapshot);
      const assistantReply = replyWithTitleSuggestions(nextTurn.reply, nextTurn.titles ?? []);
      setHistory((previous) => [...previous, ...(action === "chat" ? [{ role: "user" as const, content: text }] : []), { role: "assistant" as const, content: assistantReply }].slice(-24));
      setPending(nextTurn.nextField);
      const tokenCount = nextTurn.usage?.totalTokens;
      setModeNotice(nextTurn.mode === "model"
        ? `Groq-KI aktiv${nextTurn.model ? ` · ${nextTurn.model}` : ""}${tokenCount !== undefined ? ` · ${tokenCount} Tokens` : ""}. ${nextTurn.notice || "Bitte Entwurf prüfen."}`
        : nextTurn.notice || "Regelbasierter Demo-Fallback. Es wurde keine KI-Antwort erzeugt.");
      if (action === "chat") setMessage("");
    } catch {
      if (aiConsent) {
        setFailedAttempt({ action, text });
        setModeNotice("Die KI-Anfrage konnte nicht abgeschlossen werden. Gespräch, Entwurf und Eingabe bleiben erhalten.");
      } else try {
        const turn = conversationalTurn(snapshot, history, text, "de", action, pending);
        setSnapshot(turn.snapshot);
        const assistantReply = replyWithTitleSuggestions(turn.reply, []);
        setHistory((previous) => [...previous, ...(action === "chat" ? [{ role: "user" as const, content: text }] : []), { role: "assistant" as const, content: assistantReply }].slice(-24));
        setPending(turn.nextField);
        setModeNotice("Die KI antwortet gerade nicht. Der regelbasierte Demo-Modus hat deine Angaben übernommen.");
        if (action === "chat") setMessage("");
      } catch { setError("Der Entwurf konnte noch nicht erstellt werden. Prüfe deine Angaben oder ändere deine Anfrage."); }
    } finally { setChatBusy(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setSuccess("");
    try {
      const response = await fetch("/api/song-inquiry", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...contact, briefing: snapshot.briefing, lyrics: snapshot.artifacts.lyrics, style: snapshot.artifacts.style, rightsConfirmed: rights, privacyConfirmed: privacy, website: "" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Der Versand war nicht erfolgreich.");
      setSuccess(`Deine unverbindliche Anfrage ist beim Geschäftspostfach eingegangen. Referenz: ${result.reference}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Deine Anfrage konnte nicht übermittelt werden. Deine Angaben sind weiterhin im Formular.");
    } finally { setBusy(false); }
  }

  const greeting = history.length ? null : welcome.de;
  return <div className="songsmith-shell smith-conversational" lang="de">
    <div className="container smith-breadcrumb"><Link href="/music-forge">MUSIC FORGE</Link><span>THE SONGSMITH</span></div>
        <header className="container smith-conversation-heading"><p className="eyebrow">DEINE GESCHICHTE. UNSER AMBOSS.</p><h1>Lass uns deinen Song vorbereiten.</h1><p>Erzähl dem Schmied von deiner Idee. Er hilft dir, die Wünsche für die persönliche Produktion zu ordnen.</p><p className="smith-local-notice" role="status" aria-live="polite">{modeNotice} Kein ACE-Aufruf und keine automatische Musikproduktion. Der Betreiber prüft jede Anfrage persönlich.</p><label className="smith-check smith-ai-consent"><input type="checkbox" checked={aiConsent} onChange={(event) => { const enabled = event.target.checked; setAiConsent(enabled); setModeNotice(enabled ? "KI-Modus ausgewählt. Deine nächste Nachricht wird an Groq gesendet; nach der Antwort siehst du, ob KI oder Demo-Fallback geantwortet hat." : "Regelbasierter Demo-Modus. Es wird keine KI-Anfrage gesendet."); }} /> KI-Dialog nutzen: Meine Nachrichten, der bisherige Gesprächsausschnitt, das Briefing und vorhandene Entwürfe werden zur Antwortgenerierung an Groq übermittelt. Nur Angaben teilen, die dafür bestimmt sind. Ohne Auswahl bleibt der Dialog lokal und regelbasiert.</label></header>
    <div className="container smith-chat-first">
      {previewModels.length > 0 && <label className="smith-model-selector">Preview-Modell vergleichen (nur dieses Preview)<select value={previewModel} onChange={(event) => setPreviewModel(event.target.value)}>{previewModels.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}</select><small>Pro Nachricht wird genau ein ausgewähltes Modell aufgerufen. Im Produktionsbetrieb bleibt GPT-OSS 120B fest eingestellt.</small></label>}
      <section className="smith-dialog" aria-labelledby="dialog-title"><div className="smith-conversation-character"><ForgeScene state={busy ? "thinking" : "idle"}/><div><h2 id="dialog-title">The Songsmith</h2><p>Zwergenschmied. Klangtüftler. Geschichtenfreund.</p></div></div>
        <div className="smith-transcript" role="log" aria-live="polite" aria-relevant="additions">{greeting && <div className="smith-message"><span className="mono">THE SONGSMITH</span><p>{greeting}</p></div>}{history.map((item, index) => <div key={index} className={`smith-message smith-message--${item.role}`}><span className="mono">{item.role === "user" ? "DU" : "THE SONGSMITH"}</span><p>{item.content}</p></div>)}</div>
        <form className="smith-compose" onSubmit={(event) => { event.preventDefault(); if (message.trim()) void converse("chat", message.trim()); }}><label htmlFor="smith-input">Was soll in deinem Song stecken?</label><textarea id="smith-input" value={message} maxLength={1400} rows={3} onChange={(event) => { setMessage(event.target.value); setFailedAttempt(null); }} placeholder="Zum Beispiel: Ein humorvoller Rocksong für Mia zum Geburtstag, über unsere Kaffeepannen."/><div><span>{message.length}/1400</span><button className="button button-primary" disabled={!message.trim() || chatBusy}>{chatBusy ? "Der Schmied denkt nach ..." : "Dem Schmied erzählen"}</button></div></form>
        {failedAttempt && aiConsent && <button className="smith-text-button" type="button" disabled={chatBusy} onClick={() => void converse(failedAttempt.action, failedAttempt.text)}>Fehlgeschlagene KI-Anfrage erneut versuchen</button>}
        <div className="smith-conversation-actions"><button className="button button-primary" disabled={chatBusy} onClick={() => void converse("generate", "Entwurf jetzt schmieden")}>Entwurf jetzt schmieden</button><button className="smith-text-button" onClick={() => setReview(true)}>Briefing direkt bearbeiten</button></div>
        <p className="smith-privacy">Persönliche Angaben sind freiwillig. Nenne nur Informationen, die du im Song und in deiner Anfrage teilen möchtest.</p>
      </section>
      <details className="smith-production smith-optional-details" open><summary>Dein Briefing <span>Im Gespräch ergänzt, jederzeit bearbeitbar</span></summary><div className="smith-fields">{fields.map(([key, label]) => <label key={key}>{label}{key === "story" || key === "wishes" ? <textarea maxLength={600} rows={3} value={snapshot.briefing[key]} onChange={(event) => setSnapshot({ ...snapshot, briefing: { ...snapshot.briefing, [key]: event.target.value } })}/> : <input maxLength={600} value={snapshot.briefing[key]} onChange={(event) => setSnapshot({ ...snapshot, briefing: { ...snapshot.briefing, [key]: event.target.value } })}/>}</label>)}</div></details>
      {(snapshot.artifacts.lyrics || snapshot.artifacts.style || review) && <section className="smith-draft-workshop"><h2>Dein Werkstück. Dein Feinschliff.</h2><p>Die Entwürfe sind Vorschläge. Prüfe und bearbeite sie vor dem Absenden. Es wird kein Song automatisch produziert.</p><label>Songtitel<input maxLength={600} value={snapshot.briefing.title} onChange={(event) => setSnapshot({ ...snapshot, briefing: { ...snapshot.briefing, title: event.target.value } })}/></label><div className="smith-editor"><label>Lyrics-Entwurf<textarea rows={14} maxLength={4000} value={snapshot.artifacts.lyrics} onChange={(event) => setSnapshot({ ...snapshot, artifacts: { ...snapshot.artifacts, lyrics: event.target.value } })}/></label></div><div className="smith-editor"><label>Musikalischer Style-Entwurf<textarea rows={5} maxLength={1000} value={snapshot.artifacts.style} onChange={(event) => setSnapshot({ ...snapshot, artifacts: { ...snapshot.artifacts, style: event.target.value } })}/></label></div>
        <form onSubmit={submit} className="smith-inquiry-form"><h3>Unverbindliche Anfrage an die Music Forge</h3><p>Der Betreiber prüft dein Briefing und meldet sich mit Machbarkeit und einem persönlichen Angebot. Preis und Lieferumfang sind noch nicht verbindlich festgelegt.</p><label>Name<input required maxLength={120} autoComplete="name" value={contact.name} onChange={(event) => setContact({ ...contact, name: event.target.value })}/></label><label>E-Mail-Adresse<input required type="email" maxLength={254} autoComplete="email" value={contact.email} onChange={(event) => setContact({ ...contact, email: event.target.value })}/></label><label className="smith-check"><input required type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)}/> Ich bestätige, dass ich die übermittelten persönlichen Angaben und Texte verwenden darf.</label><label className="smith-check"><input required type="checkbox" checked={privacy} onChange={(event) => setPrivacy(event.target.checked)}/> Ich habe die <Link href="/datenschutz" target="_blank">Datenschutzhinweise</Link> gelesen und stimme der Übermittlung meiner Anfrage per E-Mail zu.</label><button className="button button-primary" disabled={busy}>{busy ? "Anfrage wird übermittelt …" : "Unverbindliche Anfrage senden"}</button>{error && <p role="alert" className="smith-error">{error}</p>}{success && <p role="status">{success}</p>}</form>
      </section>}
      {error && !snapshot.artifacts.lyrics && <p role="alert" className="smith-error">{error}</p>}
    </div>
  </div>;
}
