import { upgradeDemoTurn } from "./intelligence";
import { type ChatInput, type Field, type Turn, missingFields } from "./schema";
import { styleDraft } from "./generators";
const questions: Record<Field, string> = {
  occasion: "Wofür soll der Song eingesetzt werden – und welchen Anlass feiern wir?",
  recipient: "Für wen schmieden wir ihn? Ein Vorname oder ein erfundener Name reicht.",
  language: "In welcher Sprache soll der Song klingen?",
  genre: "Welche Klangwelt passt? Zum Beispiel Rock, Pop, Metal, Folk oder eine Mischung.",
  mood: "Welches Gefühl soll hängen bleiben: warm, humorvoll, melancholisch oder triumphierend?",
  vocals: "Wie stellst du dir die Stimme vor? Du kannst diesen Punkt auch offenlassen.",
  story: "Welche Erinnerung oder welcher Insider gehört hinein? Bitte nur Details, die du teilen möchtest.",
  duration: "Hast du eine Wunschlänge? Das darf auch offenbleiben.",
  wishes: "Gibt es besondere Wünsche oder etwas, das auf keinen Fall hinein soll?",
  title: "Hast du schon einen Titel? Sonst schlage ich dir gern welche vor.",
};
const patterns: Partial<Record<Field, RegExp>> = {
  language: /\b(Deutsch|Englisch|Französisch|Spanisch|Italienisch|zweisprachig)\b/i,
  genre: /\b((?:(?:Heavy|Power|Symphonic|Folk|Indie|Country|Hard)\s*)?(?:Metal|Rock|Pop|Folk|Rap|Hip-Hop|Dubstep|Industrial|Schlager|Jazz|Country)(?:[- /]+(?:Rock|Pop|Metal|Folk|Rap))?)(?:song|ballade)?\b/i,
  mood: /\b(humorvoll|lustig|warmherzig|warm|emotional|melancholisch|kämpferisch|triumphierend|fröhlich|romantisch|episch|düster|motivierend)(?:e[nmrs]?)?\b/i,
  occasion: /\b(Geburtstag|Hochzeit|Jubiläum|Firmenfeier|Gaming-Abend|Gaming-Community|Abschied|Weihnachten|Valentinstag|Überraschung)\b/i,
  duration: /\b(\d(?:[,.]\d)?\s*(?:Minuten|Min|Sekunden))\b/i,
  vocals: /\b(instrumental|weibliche Stimme|männliche Stimme|Duett|Chor|raue Stimme|sanfte Stimme)\b/i,
};
function legacyDemoTurn(input: ChatInput): Turn {
  const b = { ...input.briefing }, m = input.message;
  const creative = /(?:titel|lyrics|songtext|refrain|stilprompt|style.prompt|genre.*(?:idee|erklär)|überarbeit)/i.test(m);
  let found = false;
  // Labelled fields offer an exact, unambiguous fallback for corrections.
  for (const [key, label] of [["recipient", "Empfänger|Für wen"], ["occasion", "Anlass"], ["genre", "Genre"], ["language", "Sprache"], ["mood", "Stimmung"], ["vocals", "Stimme|Gesang"], ["story", "Geschichte|Details"], ["duration", "Länge"], ["wishes", "Wünsche|Ausschlüsse"], ["title", "Titel"]] as [Field, string][]) {
    const match = m.match(new RegExp(`(?:^|[;\\n])\\s*(?:${label}):\\s*([^;\\n]+)`, "i"));
    if (match) { b[key] = match[1].trim().slice(0,600); found = true; }
  }
  for (const [key, pattern] of Object.entries(patterns) as [Field, RegExp][]) {
    const match = m.match(pattern);
    if (match && !b[key]) { b[key] = match[1]; found = true; }
  }
  if (!b.recipient) {
    const recipient = m.match(/\bfür\s+(?:(?:meine[nr]?|unsere[nr]?)\s+(?:Freund(?:in)?|Bruder|Schwester|Vater|Mutter|Team|Kolleg(?:in|en))\s+)?([A-ZÄÖÜ][\p{L}-]{1,30})/u);
    if (recipient && !/^(Geburtstag|Hochzeit|Deutsch|Englisch|Rock|Metal|Pop|Unternehmen|Freunde)$/.test(recipient[1])) b.recipient = recipient[1];
  }
  if (input.nextField && !creative && !found) b[input.nextField] = /^(offen|überspringen|weiß ich nicht|weiss ich nicht)$/i.test(m.trim()) ? "Noch offen – gemeinsam entscheiden" : m.slice(0,600);
  // Keep the complete first message as context, not a fabricated biography.
  if (!b.story && !creative && !input.history.some(item => item.role === "user")) b.story = m.slice(0,600);
  const artifacts = { ...input.artifacts };
  const titles = creative && /titel/i.test(m) ? ["Für dich geschmiedet", b.recipient ? `${b.recipient} – unser eigener Klang` : "Unser eigener Klang", "Funken, die bleiben"] : [];
  let reply = "Das ist gutes Material für die Esse. ";
  if (titles.length) reply = "Drei Titelrohlinge liegen bereit. Wähle einen aus oder bearbeite den Titel direkt im Briefing. ";
  if (/lyrics|songtext|refrain|überarbeit/i.test(m)) {
    const direction = m.replace(/\s+/g," ").slice(0,160);
    artifacts.lyrics = `[Strophe]\n${b.recipient ? `Für ${b.recipient} soll dieser Klang entstehen,` : "Aus einer Idee soll ein Lied entstehen,"}\nwir lassen neue Funken durch die Zeilen gehen.\n${b.occasion ? `Zum Anlass „${b.occasion}“ halten wir kurz an,` : "Ein kleiner Anfang, der noch wachsen kann,"}\nund fangen mit dem an, was uns verbinden kann.\n\n[Refrain]\nEin Funke wird zu einem Lied,\nein Klang, der mit uns weiterzieht.\nWas uns verbindet, klingt hier an,\ndamit daraus dein Song entstehen kann.\n\n[Redaktionsnotiz – nicht mitsingen]\nDeine Details: ${b.story || "noch ergänzen"}\nÜberarbeitungswunsch: ${direction}\nRegelbasierter Rohentwurf; Metrik, Inhalt und persönliche Bezüge bitte bearbeiten.`.slice(0,4000);
    reply = "Ein erster Textrohling ist fertig – noch kein fertiger Songtext. Im Lyrics-Feld kannst du jede Zeile ändern. Dein Feedback steht als Redaktionsnotiz dabei; im Demo-Modus ist die Überarbeitung bewusst begrenzt. ";
  }
  if (/stilprompt|style.prompt/i.test(m)) { artifacts.style = styleDraft({briefing:b,artifacts}); reply = "Der Stilentwurf liegt bereit. Er ist eine manuelle Produktionshilfe, kein Aufruf bei einem Musikgenerator. "; }
  if (/genre.*(?:idee|erklär)|musik.*(?:misch|kombin)/i.test(m)) reply = "Rock bringt Gitarren und Vorwärtsdrang, Folk eine erzählerische Wärme. Eine Mischung kann beides verbinden. Für eine ruhigere Geschichte wäre akustischer Pop ein anderer Weg. Das sind Ideen, keine festgelegten Wünsche. ";
  const missing = missingFields(b);
  const nextField = missing[0] || null;
  reply += nextField ? questions[nextField] : "Der Kern des Briefings steht. Ergänze freiwillige Details rechts und prüfe alles über „Briefing prüfen“. Eine Chatnachricht bestätigt nichts automatisch.";
  return { briefing:b, artifacts, reply, nextField, titles, mode:"demo", notice:"Regelbasierter Demo-Modus · keine KI- oder Musikgenerator-Anfrage." };
}

export function demoTurn(input: ChatInput): Turn { return upgradeDemoTurn(input, legacyDemoTurn(input)); }
