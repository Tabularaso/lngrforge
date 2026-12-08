export const fields = [
  ["occasion", "Anlass & Verwendung"], ["recipient", "Für wen?"],
  ["language", "Sprache"], ["genre", "Genre & Einflüsse"],
  ["mood", "Gefühl & Energie"], ["vocals", "Gesang & Stimme"],
  ["story", "Geschichten & Details"], ["duration", "Länge"],
  ["wishes", "Wünsche & Ausschlüsse"], ["title", "Songtitel"],
] as const;
export type Field = typeof fields[number][0];
export type Briefing = Record<Field, string>;
export type Message = { role: "user" | "assistant"; content: string };
export type Artifacts = { lyrics: string; style: string };
export const productionFields = [["subgenre","Subgenre"],["tempo","Tempo"],["instruments","Instrumentierung"],["dynamics","Dynamik"],["structure","Songstruktur"],["exclusions","Musikalische Ausschlüsse"]] as const;
export type Production = Record<typeof productionFields[number][0],string>;
export const emptyProduction = ():Production => Object.fromEntries(productionFields.map(([key])=>[key,""])) as Production;
export type Snapshot = { briefing: Briefing; artifacts: Artifacts; production?:Production };
export function parseProduction(value:unknown):Production { const data=record(value); exactKeys(data,productionFields.map(([key])=>key)); return Object.fromEntries(productionFields.map(([key])=>[key,text(data[key],250)])) as Production; }
export type Turn = Snapshot & { reply: string; nextField: Field | null; titles: string[]; mode: "demo" | "model"; notice: string };
export type ChatInput = Snapshot & { message: string; history: Message[]; nextField: Field | null; aiConsent?: boolean; syntheticData?: boolean };
export const requiredFields: Field[] = ["occasion", "recipient", "language", "genre", "mood"];
export const emptyBriefing = (): Briefing => Object.fromEntries(fields.map(([key]) => [key, ""])) as Briefing;
export const greeting = "Willkommen in meiner Schmiede! Hier bekommen Geschichten ihren eigenen Sound. Für wen und zu welchem Anlass soll dein Song entstehen? Du darfst gleich alles erzählen, was schon feststeht.";
export class InputError extends Error {}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InputError("Ungültige Datenstruktur.");
  return value as Record<string, unknown>;
}
export function exactKeys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new InputError("Unerwartetes Datenfeld.");
}
const credential = /(?:sk-[a-z0-9_-]{18,}|AKIA[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY-----|\beyJ[\w-]{15,}\.[\w-]{15,}\.[\w-]{10,})/i;
export function text(value: unknown, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw new InputError("Text fehlt, ist zu lang oder enthält ungültige Zeichen.");
  const result = value.trim();
  if (required && !result) throw new InputError("Bitte die erforderlichen Angaben ergänzen.");
  if (credential.test(result)) throw new InputError("Bitte keine Zugangsdaten oder Schlüssel übermitteln.");
  return result;
}
export function parseBriefing(value: unknown): Briefing {
  const data = record(value); exactKeys(data, fields.map(([key]) => key));
  return Object.fromEntries(fields.map(([key]) => [key, text(data[key], 600)])) as Briefing;
}
export function parseArtifacts(value: unknown): Artifacts {
  const data = record(value); exactKeys(data, ["lyrics", "style"]);
  return { lyrics: text(data.lyrics, 4000), style: text(data.style, 1000) };
}
export function parseSnapshot(value: unknown): Snapshot {
  const data = record(value); exactKeys(data, ["briefing", "artifacts", "production"]);
  return { briefing: parseBriefing(data.briefing), artifacts: parseArtifacts(data.artifacts), ...(data.production===undefined?{}:{production:parseProduction(data.production)}) };
}
export function parseChat(value: unknown): ChatInput {
  const data = record(value); exactKeys(data, ["message", "history", "briefing", "artifacts", "nextField", "aiConsent", "syntheticData", "production"]);
  if (!Array.isArray(data.history) || data.history.length > 16) throw new InputError("Der Gesprächsausschnitt ist zu lang.");
  if (data.aiConsent !== undefined && typeof data.aiConsent !== "boolean") throw new InputError("Ungültige KI-Zustimmung.");
  if (data.syntheticData !== undefined && typeof data.syntheticData !== "boolean") throw new InputError("Ungültige Testdatenangabe.");
  const history = data.history.map(item => {
    const message = record(item); exactKeys(message, ["role", "content"]);
    if (message.role !== "user" && message.role !== "assistant") throw new InputError("Ungültige Gesprächsrolle.");
    return { role: message.role, content: text(message.content, 1600, true) } as Message;
  });
  if (history.reduce((sum, item) => sum + item.content.length, 0) > 12000) throw new InputError("Der Gesprächsausschnitt ist zu umfangreich.");
  if (data.nextField !== null && !fields.some(([key]) => key === data.nextField)) throw new InputError("Unbekannte Rückfrage.");
  return { message: text(data.message, 1400, true), history, briefing: parseBriefing(data.briefing), artifacts: parseArtifacts(data.artifacts), nextField: data.nextField as Field | null, aiConsent: data.aiConsent === true, syntheticData: data.syntheticData===true, ...(data.production===undefined?{}:{production:parseProduction(data.production)}) };
}
export function parseTurn(value: unknown): Turn {
  const data = record(value); exactKeys(data, ["reply", "briefing", "artifacts", "nextField", "titles", "mode", "notice", "production"]);
  if (!Array.isArray(data.titles) || data.titles.length > 3) throw new InputError("Ungültige Titelvorschläge.");
  if (data.nextField !== null && !fields.some(([key]) => key === data.nextField)) throw new InputError("Ungültige Rückfrage.");
  if (data.mode !== "demo" && data.mode !== "model") throw new InputError("Ungültiger Modus.");
  return { reply: text(data.reply, 1600, true), briefing: parseBriefing(data.briefing), artifacts: parseArtifacts(data.artifacts), nextField: data.nextField as Field | null, titles: data.titles.map(item => text(item, 100, true)), mode: data.mode, notice: text(data.notice, 300), ...(data.production===undefined?{}:{production:parseProduction(data.production)}) };
}
export function missingFields(briefing: Briefing): Field[] { return requiredFields.filter(key => !briefing[key]); }
