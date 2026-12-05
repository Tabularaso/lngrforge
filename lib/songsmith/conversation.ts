import {demoTurn} from "./demo";
import {planConversation,creativeDraft} from "./intelligence";
import {styleDraft} from "./generators";
import {emptyBriefing,type Snapshot,type Message,type Field} from "./schema";
export type Origin="customer"|"demo";
export type Provenance=Record<"lyrics"|"style",{createdBy:Origin|null;lastChangedBy:Origin|null}>;
export const emptyProvenance=():Provenance=>({lyrics:{createdBy:null,lastChangedBy:null},style:{createdBy:null,lastChangedBy:null}});
export const welcome={de:"Willkommen in meiner Schmiede! Ich bin der Songsmith — Zwerg, Klangtüftler und gelegentlich etwas zu dramatisch. Für wen darf ich heute einen musikalischen Schatz schmieden?",en:"Welcome to my forge! I'm the Songsmith — dwarf, tune-tinkerer and occasionally far too dramatic. Who deserves a musical treasure today?"};
export type DemoAction="chat"|"generate"|"reviseLyrics"|"reviseStyle";
export function conversationalTurn(snapshot:Snapshot,history:Message[],message:string,lang:"de"|"en",action:DemoAction,pending:Field|null){
 const input={...snapshot,history,message,nextField:pending,aiConsent:false};
 const base=demoTurn(input),english=lang==="en";
 // Conversation gathers facts, never implicitly replaces pasted or generated work.
 let briefing={...base.briefing};const artifacts={...snapshot.artifacts};
 if(action!=="chat")briefing={...snapshot.briefing};
 if(!briefing.recipient){const m=message.match(/(?:für|for)\s+(?:(?:meine[nr]?|my)\s+(?:freundin|freund|friend|sister|brother|partner)\s+)?([A-ZÄÖÜ][\p{L}-]{1,30})/u);if(m&&!/^(?:Rock|Metal|Geburtstag|Birthday|English|Deutsch)$/.test(m[1]))briefing.recipient=m[1];}
 if(!briefing.occasion&&/birthday/i.test(message))briefing.occasion="Birthday";
 if(!briefing.mood&&/emotional|warm|gentle/i.test(message))briefing.mood=message.match(/emotional|warm|gentle/i)![0];
 if(action==="chat"&&snapshot.briefing.story&&message.length>15&&!/^(?:Genre|Sprache|Language|Stimme|Vocals|Titel|Title):/i.test(message)&&!planConversation(input).conflicts.length){
  // Keep additional personal details, with the same existing bounded field.
  if(!/^(?:ja|yes|okay|ok|danke|thanks)\b/i.test(message)&&briefing.story===snapshot.briefing.story)briefing.story=(snapshot.briefing.story+"\n"+message).slice(0,600);
 }
 const plan=planConversation({...input,briefing});
 const questions:Partial<Record<Field,string>>=english?{recipient:"Who is the song for? A fictional name works too.",language:"Which language should the lyrics use?",genre:"What sound should we aim for — or shall I start with a freely editable rock draft?"}:{recipient:"Für wen ist der Song? Ein erfundener Name ist auch willkommen.",language:"In welcher Sprache soll der Song klingen?",genre:"Welche Klangwelt passt — oder soll ich mit einem frei bearbeitbaren Rockentwurf loslegen?"};
 let nextField:Field|null=!briefing.recipient?"recipient":!briefing.language?"language":!briefing.genre?"genre":null;
 let reply=nextField?questions[nextField]!:english?"That's enough metal for the anvil. I can draft the song now; personal details or an inside joke are welcome, but never mandatory.":"Das ist genug Metall für den Amboss! Ich kann den Entwurf jetzt schmieden. Persönliche Details oder ein Insider sind willkommen, aber keine Pflicht.";
 if(plan.conflicts.length){nextField=plan.conflicts[0];reply=english?"Those directions conflict. Which one should we keep?":"Die beiden Richtungen widersprechen sich. Welche soll gelten?";}
 const suggestions:string[]=[];
 if(action==="generate"){
  if(plan.conflicts.length)throw new Error("CONFLICT_REQUIRES_CLARIFICATION");
  const defaults={recipient:english?"Your story (editable suggestion)":"Deine Geschichte (bearbeitbarer Vorschlag)",occasion:english?"Personal song draft":"Persönlicher Songentwurf",language:english?"English":"Deutsch",genre:"Rock",mood:english?"Warm, hopeful (suggestion)":"Warm, hoffnungsvoll (Vorschlag)"};
  for(const [key,value] of Object.entries(defaults) as [Field,string][])if(!briefing[key]){briefing[key]=value;suggestions.push(key);}
  const draftInput={...input,briefing,message:english?"Create lyrics and style prompt":"Lyrics und Style-Prompt entwerfen"};
  if(!artifacts.lyrics)artifacts.lyrics=creativeDraft(draftInput,{...plan,intent:"lyrics",target:null,targetAmbiguous:false});
  if(!artifacts.style)artifacts.style=styleDraft({...snapshot,briefing,artifacts:{...artifacts,style:""}});
  reply=english?"The draft is ready for your pencil. Existing material stayed untouched. Nothing is approved or ordered.":"Der Entwurf liegt unter deinem Rotstift. Vorhandene Texte bleiben unberührt. Noch ist nichts freigegeben oder bestellt.";nextField=null;
 }else if(action==="reviseLyrics"){
  if(!artifacts.lyrics)throw new Error("NO_LYRICS_TO_REVISE");
  const revision=demoTurn({...input,briefing,message});
  if(revision.artifacts.lyrics===artifacts.lyrics)throw new Error("REVISION_TARGET_REQUIRED");
  artifacts.lyrics=revision.artifacts.lyrics;
  reply=english?"The requested lyric revision is ready. Please review the new version; your style prompt stayed untouched.":"Die gewünschte Textrevision ist fertig. Prüfe die neue Fassung; dein Style-Prompt bleibt unverändert.";nextField=null;
 }else if(action==="reviseStyle"){
  if(!artifacts.style)throw new Error("NO_STYLE_TO_REVISE");
  artifacts.style=artifacts.style+"\n"+(english?"Requested direction: ":"Gewünschte Richtung: ")+message;
  if(artifacts.style.length>1024)throw new Error("STYLE_LIMIT_REQUIRES_MANUAL_EDIT");
  reply=english?"Your requested direction was added to the style draft. Lyrics stayed untouched; check and edit the wording before approval.":"Deine gewünschte Richtung ergänzt den Stilentwurf. Die Lyrics bleiben unverändert; bitte vor der Freigabe prüfen und feinschleifen.";nextField=null;
 }
 return {snapshot:{briefing,artifacts,...(snapshot.production?{production:snapshot.production}:{})},reply,nextField,suggestions,mode:"demo" as const};
}
export function freshSnapshot():Snapshot{return {briefing:emptyBriefing(),artifacts:{lyrics:"",style:""}};}
