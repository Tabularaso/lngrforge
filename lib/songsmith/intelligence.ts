import { lyricSections, sectionKind } from "./sections";
import { emptyBriefing, missingFields, type ChatInput, type Field, type Snapshot, type Turn } from "./schema";
export type Intent = "briefing" | "titles" | "genre_advice" | "lyrics" | "revise_lyrics" | "style" | "lyrics_style";
export type ConversationPlan = { intent: Intent; target: "chorus" | "verse2" | "bridge" | null; targetAmbiguous:boolean; english: boolean; updates: Partial<Record<Field,string>>; conflicts: Field[] };
const languages: [RegExp,string][] = [[/\b(?:deutsch\w*|german)\b/i,"Deutsch"],[/\b(?:englisch\w*|english)\b/i,"Englisch"],[/\b(?:spanisch\w*|spanish)\b/i,"Spanisch"]];
export function requestedArtifacts(message:string){
 const hasLyrics=/lyrics|songtext|refrain|chorus|strophe|verse|bridge|brücke|hook/i.test(message),hasStyle=/style[ -]?prompt|stilprompt|production prompt|\bstyle\b/i.test(message);
 const informational=/^(?:was\b|welch\w*\b|wie\b|warum\b|what\b|which\b|how\b|why\b|can I\b|can you explain|could you explain|erkläre|erklär mir|explain)/i.test(message.trim())&&!/erstelle|schreibe|schmiede|generiere|create|generate|write|revise|überarbeite/i.test(message);
 const noLyrics=/(?:keine?\s+|ohne\s+|no\s+)(?:lyrics|songtext)|(?:nur|only)\s+(?:den?\s+)?(?:style(?:[ -]prompt)?|stilprompt)/i.test(message);
 const noStyle=/(?:keine?n?\s+|ohne\s+|no\s+)(?:style(?:[ -]prompt)?|stilprompt)|(?:nur|only)\s+(?:die\s+)?(?:lyrics|songtext)|(?:lyrics|songtext)\s+only/i.test(message);
 return {lyrics:hasLyrics&&!noLyrics&&!informational,style:hasStyle&&!noStyle&&!informational,informational};
}
export function planConversation(input:ChatInput):ConversationPlan {
  const m=input.message;
  const englishPattern=/\b(?:I want|please|make|write|song about|more|less|keep|change|suggest|explain|create|revise|second verse|bridge|hook)\b/i;
  const germanPattern=/\b(?:ich|bitte|mach|schreib|möchte|weniger|mehr|bleib|zweite Strophe)\b/i;
  const english=!germanPattern.test(m)&&(englishPattern.test(m)||[...input.history].reverse().some(item=>item.role==="user"&&englishPattern.test(item.content)));
  let intent:Intent="briefing";
  if(/titel|title/i.test(m))intent="titles";
  if(/genre.*(?:erklär|idee|explain|suggest)|(?:explain|suggest).*genre/i.test(m))intent="genre_advice";
  if(/lyrics|songtext|refrain|chorus|strophe|verse|kitsch|catchier|eingängiger|aggressiver|bridge|hook/i.test(m)) intent=input.artifacts.lyrics && /mach|make|more|less|weniger|mehr|revise|überarbeit|zweite|second|refrain|chorus|catchier|eingängiger|aggressiver|bridge|hook|ändere|change|nur|only/i.test(m)?"revise_lyrics":"lyrics";
  if(/style.prompt|stilprompt|production prompt/i.test(m))intent="style";
  const requests=requestedArtifacts(m);
  if(requests.informational&&intent!=="genre_advice")intent="briefing";
  else if(requests.lyrics&&requests.style)intent="lyrics_style";
  else if(requests.style)intent="style";
  else if(requests.lyrics&&intent==="style")intent="lyrics";
  const targets:NonNullable<ConversationPlan["target"]>[]=[];
  if(/refrain|chorus|hook/i.test(m))targets.push("chorus");
  if(/zweite.*strophe|strophe\s*2|second verse|verse\s*2/i.test(m))targets.push("verse2");
  if(/bridge|brücke/i.test(m))targets.push("bridge");
  const target=targets.length===1?targets[0]:null;
  const updates:ConversationPlan["updates"]={},conflicts:Field[]=[];
  const langs=languages.filter(([pattern])=>pattern.test(m));
  if(langs.length>1 && !/zweisprach|bilingual/i.test(m))conflicts.push("language");
  else if(langs.length===1)updates.language=langs[0][1];
  else if(langs.length>1)updates.language="Deutsch / Englisch · zweisprachig";
  const genres=[...m.matchAll(/\b(?:heavy metal|folk rock|country rock|hard rock|indie pop|metal|rock|pop|folk|rap|jazz|dubstep|industrial)(?:song|ballade)?\b/gi)].map(match=>match[0].replace(/song|ballade/gi,""));
  const unique=[...new Set(genres.map(g=>g.toLowerCase()))];
  if(unique.length>1 && /\b(?:oder|or)\b/i.test(m))conflicts.push("genre");
  else if(unique.length===1)updates.genre=genres[0][0].toUpperCase()+genres[0].slice(1);
  else if(unique.length>1 && /misch|mix|kombin|blend/i.test(m))updates.genre=genres.join(" / ");
  const mood=m.match(/\b(humorvoll|lustig|melancholisch|kämpferisch|triumphierend|romantisch|episch|düster|funny|playful|melancholic|triumphant|aggressive|hopeful)(?:e[nmrs]?)?\b/i);
  if(mood)updates.mood=mood[1];
  const character=m.match(/(?:über|about)\s+([A-ZÄÖÜ][\p{L}-]{1,30})/u);
  if(character && !input.briefing.recipient){updates.recipient=character[1];updates.occasion=english?"Story-based character song":"Erzählerischer Charaktersong";}
  const explicitName=m.match(/(?:Empfänger|Für wen|Recipient):\s*([^;\n]+)/i);if(explicitName)updates.recipient=explicitName[1].trim().slice(0,600);
  for(const [field,label] of [["recipient","Empfänger|Für wen|Recipient"],["occasion","Anlass|Occasion"],["genre","Genre"],["language","Sprache|Language"],["mood","Stimmung|Mood"],["vocals","Stimme|Gesang|Vocals"],["story","Geschichte|Details|Story"],["duration","Länge|Duration"],["wishes","Wünsche|Ausschlüsse|Wishes"],["title","Titel|Title"]] as [Field,string][]){
    const explicit=m.match(new RegExp(`(?:^|[;\\n])\\s*(?:${label}):\\s*([^;\\n]+)`,"i"));
    if(explicit)updates[field]=explicit[1].trim().slice(0,600);
  }
  // A refrain/verse direction is not a decision to change the whole song.
  if(intent==="revise_lyrics"&&target&&!/ganze[nsr]? (?:song|lied)|whole song|global|(?:^|[;\n])(?:Genre|Stimmung|Mood):/i.test(m)){delete updates.mood;delete updates.genre;}
  if(conflicts.includes("genre"))delete updates.genre;
  if(conflicts.includes("language"))delete updates.language;
  // Questions about a genre are suggestions, not a decision to switch genres.
  if(intent==="genre_advice")delete updates.genre;
  if(/^(?:Anlass|Occasion|Empfänger|Recipient|Genre|Sprache|Language|Stimmung|Mood|Stimme|Vocals|Geschichte|Story|Wünsche|Wishes|Titel|Title):/i.test(m.trim()))intent="briefing";
  return {intent,target,targetAmbiguous:intent==="revise_lyrics"&&targets.length>1,english,updates,conflicts};
}
export function applyPlannedBriefing(input:ChatInput, plan:ConversationPlan, candidate=input.briefing){
  const b={...candidate,...plan.updates};
  for(const field of plan.conflicts)b[field]=input.briefing[field];
  return b;
}
function englishSong(snapshot:Snapshot){return /englisch|english/i.test(snapshot.briefing.language);}
export { lyricSections } from "./sections";
function targetHeader(header:string,target:ConversationPlan["target"]){return sectionKind(header)===target;}
export function preservesUntargeted(before:string,after:string,target:ConversationPlan["target"]):boolean{
  if(!target)return true;
  const old=lyricSections(before),next=lyricSections(after);
  if(!old.length||old.length!==next.length||!old.some(s=>targetHeader(s.header,target)))return false;
  if(old.map(s=>s.header+s.body).join("")!==before || next.map(s=>s.header+s.body).join("")!==after)return false;
  return old.every((section,index)=>section.header===next[index].header&&(targetHeader(section.header,target)||section.body===next[index].body));
}
function verseTwo(input:ChatInput,en:boolean){
  const inventions=/erfind|invention/i.test(input.message);
  if(/humor|funny|lustig/i.test(input.message))return en?"We built a wheel; it rolled away.\nThe lab report says: try next day.\nOur kettle whistles, proud and loud;\na tiny triumph draws a crowd.\n":"Das erste Rad rollt ohne Plan,\nwir schreiben: morgen noch mal dran.\nDer Kessel pfeift, der Versuch gelingt,\nwenn Neugier uns zum Lachen bringt.\n";
  return en ? (inventions?"A wheel, a wire, a question in the night,\nwe test the dark and teach a spark to light.\nNo borrowed miracle, no crown of gold,\njust hands that build what yesterday called bold.\n":"We take the pieces, lay them side by side,\nand let the smallest victories turn the tide.\nA different story waits beyond the door,\nwe find a reason, then we build one more.\n") : (inventions?"Ein Rad, ein Draht, die Frage bleibt nicht klein,\nwir bauen Stück für Stück ein Morgen ein.\nKein Zauberwort, nur Neugier und Verstand,\ndie nächste Idee wächst unter unsrer Hand.\n":"Wir legen unsre kleinen Siege nebeneinander,\naus einem ersten Schritt wird langsam ein Miteinander.\nWas gestern noch unmöglich schien, fängt heute bei uns an,\nweil jede gute Geschichte weiterwachsen kann.\n");
}
function chorus(input:ChatInput,en:boolean){
  const force=/aggress|kämpfer|harder/i.test(input.message),humor=/humor|funny|kitsch/i.test(input.message),science=/wissenschaft|science|scientist|erfind/i.test(input.briefing.story);
  if(/kürzer|shorter/i.test(input.message))return en?"One spark! Build it back!\nScience keeps us on the track!\n":"Ein Funke! Bau es auf!\nUnsre Neugier hält uns drauf!\n";
  const catchy=/catchier|eingängiger/i.test(input.message);
  if(catchy)return en?"One spark! One spark! Build it back!\nOne heart! One heart! Stay on track!\nSing it once, then sing it twice,\nwe bring the story back to life!\n":"Ein Funke! Ein Funke! Stimm mit ein!\nEin Lied! Ein Lied! Für uns allein!\nSing es einmal, sing es laut,\nweil unser Klang auf morgen baut!\n";
  if(en)return force?"Strike the stone, wake the flame!\nBuild it back and claim the day!\nNot a whisper, not a prayer —\nwe put tomorrow in the air!\n":humor?`One more spark, one more try,\nif it blows up — well, at least we know why!\nBuild it back, let the good times start,\na little more ${science?"science":"laughter"}, a lot more heart!\n`:science?"Build it back, one spark at a time,\nturn a question into rhythm and rhyme.\nCount us in, let a new world start,\nwith a stubborn mind and a beating heart!\n":"Here we are, let the story begin,\none little spark and we all join in.\nSing it loud, let the good times start,\nthis is our song, this is our heart!\n";
  return force?"Schlag den Stein und weck die Glut!\nWir bauen morgen — voller Mut.\nKein leises Vielleicht, kein Warten im Wind,\nwir zeigen der Welt, wer wir wirklich sind!\n":humor?"Noch ein Funke, noch ein Versuch,\nwenn's wieder knallt, kommt's ins Tagebuch!\nEin bisschen Chaos, ein guter Plan,\nwir lachen kurz und fangen wieder an!\n":"Ein Funke mehr, ein neuer Klang,\nwir tragen unsre Geschichte entlang.\nStimm mit uns ein, fang heute an,\nweil aus uns beiden mehr werden kann!\n";
}
export function creativeDraft(input:ChatInput,plan:ConversationPlan):string{
  const en=englishSong(input),b=input.briefing,who=b.recipient|| (en?"our story":"unsere Geschichte");
  const science=/wissenschaft|scientist|science|menschheit|humanity/i.test(b.story);
  const years=b.story.match(/5[.,]?000|five thousand/i);
  const cup=/kaffee|coffee/i.test(b.story);
  const opening=en ? science?`${years?"Five thousand years":"So many years"}, then open up your eyes,\n${who}, there's a question in the skies.\nThe world is quiet, but your mind won't sleep,\na promise made is still a promise we keep.\n`:`${who}, this page belongs to you,\nwe take the little things and make them new.\n${cup?"A wandering coffee cup has joined the show,":"A story only we could ever know,"}\nwe find the beat and let the feeling grow.\n` : science?`${who}, die Welt hält ihren Atem an,\nweil mit der ersten Frage alles wachsen kann.\nDie Jahre lagen still, jetzt kommt Bewegung rein,\naus einem kleinen Funken wird ein Neubeginn aus Stein.\n`:`${who}, heut gehört dir dieser Klang,\nwir fangen mit den kleinen Dingen an.\n${cup?"Die Kaffeetasse geht schon wieder auf Tour,":"Aus unsrer Geschichte wird eine eigne Spur,"}\nund feiern, was uns verbindet — dafür sind wir hier.\n`;
  if(plan.intent==="revise_lyrics"&&input.artifacts.lyrics){
    if(plan.targetAmbiguous)return input.artifacts.lyrics;
    if(plan.target){const parts=lyricSections(input.artifacts.lyrics);if(!parts.some(s=>targetHeader(s.header,plan.target)))return input.artifacts.lyrics;
      return parts.map(s=>s.header+(targetHeader(s.header,plan.target)?(plan.target==="chorus"?chorus(input,en):plan.target==="bridge"?(en?"One question stays, one spark survives.\nWe build tomorrow, side by side.\n":"Ein Funke bleibt, ein neuer Schritt.\nWir nehmen unsre Hoffnung mit.\n"):verseTwo(input,en))+(/\n\n$/.test(s.body)?"\n":""):s.body)).join("");}
  }
  return `${en?"[Verse 1]":"[Strophe 1]"}\n${opening}\n${en?"[Chorus]":"[Refrain]"}\n${chorus(input,en)}\n${en?"[Verse 2]":"[Strophe 2]"}\n${verseTwo(input,en)}\n${en?"[Bridge]":"[Bridge]"}\n${en?"Not every answer has to come tonight,\nwe keep the question and we keep the light.":"Nicht jede Frage braucht sofort ein Ziel,\nwir halten unsre Richtung — und das Gefühl."}`;
}
export function upgradeDemoTurn(input:ChatInput,base:Turn):Turn{
  const plan=planConversation(input),briefing=applyPlannedBriefing(input,plan,base.briefing);
  for(const key of Object.keys(emptyBriefing()) as Field[]) if(input.briefing[key]&&!plan.updates[key])briefing[key]=input.briefing[key];
  const updated={...input,briefing},artifacts={...base.artifacts};
  const en=plan.english;
  let reply=base.reply;
  if(plan.intent==="briefing"&&/^(?:Anlass|Occasion|Empfänger|Recipient|Genre|Sprache|Language|Stimmung|Mood|Stimme|Vocals|Geschichte|Story|Wünsche|Wishes|Titel|Title):/i.test(input.message.trim())){artifacts.lyrics=input.artifacts.lyrics;artifacts.style=input.artifacts.style;}
  if(plan.conflicts.length){artifacts.lyrics=input.artifacts.lyrics;artifacts.style=input.artifacts.style;}
  if(plan.conflicts.length)reply=en?`Two directions clash (${plan.conflicts.join(", ")}). Which should we keep? I have not overwritten that choice.`:`Da passen zwei Angaben noch nicht zusammen (${plan.conflicts.join(", ")}). Welche Richtung soll gelten? Ich habe diese Entscheidung nicht überschrieben.`;
  else if((plan.intent==="lyrics"||plan.intent==="revise_lyrics"||plan.intent==="lyrics_style")&&missingFields(briefing).length){
    artifacts.lyrics=input.artifacts.lyrics;artifacts.style=input.artifacts.style;
    reply=en?"Before drafting, please complete the highlighted core details. Optional details can stay empty.":"Vor dem Entwurf fehlen noch Kernangaben. Bitte ergänze die markierten Felder; freiwillige Details dürfen offenbleiben.";
  }
  else if(plan.intent==="lyrics"||plan.intent==="revise_lyrics"||plan.intent==="lyrics_style"){
    artifacts.lyrics=creativeDraft(updated,plan);
    reply=plan.targetAmbiguous?"Du hast mehrere Zielabschnitte genannt. Bitte wähle einen Abschnitt pro Änderung; der Entwurf bleibt unverändert.":plan.target&&input.artifacts.lyrics&&!lyricSections(input.artifacts.lyrics).some(s=>targetHeader(s.header,plan.target))?"Diesen Abschnitt finde ich im Entwurf noch nicht. Bitte ergänze eine eindeutige Abschnittsüberschrift; ich habe den Text erhalten.":en?"A fresh draft is on the anvil. Check the story, rhythm and rights before confirming it. Targeted revisions keep the other sections unchanged.":"Ein neuer Textrohling liegt auf dem Amboss. Prüfe Geschichte, Rhythmus und Rechte, bevor du ihn bestätigst. Bei gezielten Überarbeitungen bleiben die anderen Abschnitte erhalten.";
  }else if(en){
    const missing=missingFields(briefing);const questions:Record<string,string>={occasion:"What is the occasion or intended use?",recipient:"Who is the song for? A fictional name is fine.",language:"Which language should the lyrics use?",genre:"What musical direction should we forge?",mood:"What feeling should stay with the listener?"};
    reply=plan.intent==="titles"?"Three title ideas are ready. Choose one or edit the title in your briefing.":plan.intent==="genre_advice"?"Rock brings guitar-driven energy; folk adds storytelling warmth. A blend could work, but I will not change your genre without a decision.":missing.length?questions[missing[0]]:"The core is ready. What detail or turning point should make the story yours? You can also review the full briefing. Chat does not confirm or send anything.";
  }
  const missing=missingFields(briefing);
  if(plan.intent==="briefing"&&!missing.length&&!plan.conflicts.length&&!en)reply="Der Kern steht. Welcher Wendepunkt oder Insider soll die Geschichte unverwechselbar machen? Du kannst freiwillige Details ergänzen danach „Songfassung prüfen“ öffnen. Eine Chatnachricht bestätigt nichts automatisch.";
  let titles=plan.intent==="titles"&&en?["One Spark at a Time",`${briefing.recipient||"Our Story"}: The Next Chapter`,"Build It Back"]:base.titles;
  if(plan.intent==="briefing"&&!missing.length&&!plan.conflicts.length&&!input.history.some(item=>item.role==="user"))titles=englishSong(updated)?[`${briefing.recipient||"Our Story"}: One Spark at a Time`,"Build It Back"]:[`${briefing.recipient||"Deine Geschichte"}: Unser eigener Klang`,"Funken, die bleiben"];
  return {...base,briefing,artifacts,reply,titles,nextField:plan.conflicts[0]||missing[0]||null,...(input.production?{production:input.production}:{})};
}
export function validateEvolution(input:ChatInput,candidate:Turn):Turn{
  const plan=planConversation(input);
  if(plan.targetAmbiguous && candidate.artifacts.lyrics!==input.artifacts.lyrics)throw new Error("AMBIGUOUS_REVISION_TARGET");
  if(plan.intent==="revise_lyrics"&&plan.target&&!preservesUntargeted(input.artifacts.lyrics,candidate.artifacts.lyrics,plan.target))throw new Error("UNRELATED_LYRICS_CHANGED");
  const briefing={...candidate.briefing};
  for(const key of Object.keys(emptyBriefing()) as Field[]){
    const expected=plan.updates[key]??input.briefing[key];
    if(plan.conflicts.includes(key)&&candidate.briefing[key]!==input.briefing[key])throw new Error("AMBIGUOUS_UPDATE");
    if(expected&&candidate.briefing[key]!==expected){
      if(!equivalentEcho(key,expected,candidate.briefing[key]))throw new Error("KNOWN_BRIEFING_CHANGED");
    }
    if(expected)briefing[key]=expected;
  }
  if(plan.intent==="revise_lyrics" && candidate.artifacts.style!==input.artifacts.style)throw new Error("UNRELATED_STYLE_CHANGED");
  if(plan.intent==="revise_lyrics" && JSON.stringify(candidate.production)!==JSON.stringify(input.production))throw new Error("UNRELATED_PRODUCTION_CHANGED");
  return {...candidate,briefing};
}

// Deliberately finite spelling equivalences, never fuzzy semantic similarity.
// Names, numbers, negations, exclusions, voice and language cannot be changed.
const spelling:Record<string,string>={humurvolle:"humorvolle",humorvolle:"humorvolle",geburstag:"geburtstag",geburtstag:"geburtstag",persönlcihe:"persönliche",persönliche:"persönliche"};
export function equivalentEcho(field:Field,original:string,echo:string):boolean{
 if(!["wishes","story","occasion","mood"].includes(field))return false;
 const canonical=(s:string)=>s.replace(/\p{L}+/gu,word=>spelling[word.toLowerCase()]??word);
 return canonical(original)===canonical(echo);
}
