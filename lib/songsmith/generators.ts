import type { Snapshot } from "./schema";
export type Generator = "mureka" | "suno";
export const generatorProfiles = {
  mureka: { label: "Mureka · primär, manuelle Produktion", characterLimit: null as number | null },
  suno: { label: "Suno · Alternative, manuelle Produktion", characterLimit: null as number | null },
};
// Editorial export formats, not API capability claims or vendor-verified limits.
export function generatorExport(snapshot: Snapshot, generator: Generator): string {
  const profile = generatorProfiles[generator];
  const result = `${profile.label}\n\nSTILENTWURF (manuell prüfen)\n${snapshot.artifacts.style || styleDraft(snapshot)}\n\nLYRICS (nur bestätigte Fassung verwenden)\n${snapshot.artifacts.lyrics || "Noch kein Lyrics-Entwurf."}\n\nProduktionshinweis: Aktuelle Eingabefelder, Zeichenlimits, Rechte und Funktionen im gewählten Generator manuell prüfen. Keine automatische Übertragung.`;
  if (profile.characterLimit !== null && result.length > profile.characterLimit) throw new Error("Der Export überschreitet das konfigurierte Zeichenlimit; bitte manuell kürzen.");
  return result;
}
export function styleDraft({ briefing: b }: Snapshot): string {
  const result = [b.genre && `Musikrichtung: ${b.genre}.`, b.mood && `Stimmung: ${b.mood}.`, `Sprache: ${b.language || "noch offen"}.`, b.vocals && `Stimme: ${b.vocals}.`, b.duration && `Wunschlänge: ${b.duration}.`, b.wishes && `Beachten: ${b.wishes}.`, /deutsch/i.test(b.language) ? "Klare deutsche Aussprache; natürliche Wortbetonung." : "Natürliche Aussprache in der gewählten Sprache.", "Gesangsstimme und besungene Figur getrennt behandeln. Gesangsdynamik zum emotionalen Verlauf abstimmen. Lyrics möglichst texttreu umsetzen; Ergebnis manuell prüfen."].filter(Boolean).join(" ");
  if(result.length>1200) throw new Error("Der Stilentwurf ist zu lang. Bitte kürze die Angaben oder formuliere den Stil direkt im bearbeitbaren Feld.");
  return result;
}


export type QualifiedProfile={generator:Generator;version:string;limit:number|null;source:string;scope:string};
export const qualifiedProfiles:Record<Generator,QualifiedProfile>={
  mureka:{generator:"mureka",version:"api-lyrics-to-song-2026-11-17",limit:1024,source:"https://platform.mureka.ai/docs/api/operations/post-v1-song-generate.html",scope:"API prompt field; manual web UI not independently measured"},
  suno:{generator:"suno",version:"manual-unverified-2026-11-17",limit:null,source:"https://help.suno.com/en/articles/3726721",scope:"Custom Mode documented; current character ceiling not verified"},
};
export type GeneratorPrompt={text:string;characters:number;limit:number|null;qualified:boolean;omitted:string[];source:string;scope:string};
export function buildGeneratorPrompt(snapshot:Snapshot,generator:Generator,profile:QualifiedProfile=qualifiedProfiles[generator]):GeneratorPrompt{
  if(profile.generator!==generator||profile.limit!==null&&(!Number.isSafeInteger(profile.limit)||profile.limit<1||profile.limit>10000))throw new Error("Ungültiges Generatorprofil.");
  const b=snapshot.briefing,p=snapshot.production;
  const values=(name:string,value:string|undefined)=>value?`${name}: ${value}`:"";
  const core=generator==="mureka"?[
    values("Musikrichtung",b.genre),values("Gesangssprache",b.language),values("Emotion",b.mood),values("Gesang",b.vocals),values("Ausschließen",p?.exclusions),values("Kundenwünsche",b.wishes),
  ]:[values("Genre",b.genre),values("Vocal language",b.language),values("Mood",b.mood),values("Vocal character",b.vocals),values("Exclude (manually use the matching field)",p?.exclusions),values("Customer directions",b.wishes)];
  const optional=[
    {id:"subgenre",value:values(generator==="mureka"?"Subgenre":"Subgenre",p?.subgenre)},
    {id:"tempo",value:values(generator==="mureka"?"Tempo":"Tempo",p?.tempo)},
    {id:"instruments",value:values(generator==="mureka"?"Instrumentierung":"Instruments",p?.instruments)},
    {id:"dynamics",value:values(generator==="mureka"?"Dynamik":"Dynamics",p?.dynamics)},
    {id:"structure",value:values(generator==="mureka"?"Songstruktur":"Structure",p?.structure)},
    {id:"duration",value:values(generator==="mureka"?"Wunschlänge":"Requested duration",b.duration)},
    {id:"notes",value:values(generator==="mureka"?"Zusätzlicher Stilentwurf":"Additional style draft",snapshot.artifacts.style)},
  ].filter(part=>part.value);
  const join=()=>[...core,...optional.map(part=>part.value)].filter(Boolean).join(generator==="mureka"?". ":", ");
  const omitted:string[]=[];let result=join();
  while(profile.limit!==null&&result.length>profile.limit&&optional.length){const removed=optional.pop();omitted.push(removed!.id);result=join();}
  if(profile.limit!==null&&result.length>profile.limit)throw new Error("Die Kernvorgaben passen nicht in das konfigurierte Limit. Bitte Genre, Gesangssprache oder Emotion bewusst kürzer formulieren; nichts wurde abgeschnitten.");
  if(!b.genre||!b.language||!b.mood)throw new Error("Für den Stilprompt fehlen Genre, Gesangssprache oder emotionale Richtung.");
  return {text:result,characters:result.length,limit:profile.limit,qualified:profile.limit!==null,omitted,source:profile.source,scope:profile.scope};
}
export function qualifiedGeneratorExport(snapshot:Snapshot,generator:Generator):string{
  const prompt=buildGeneratorPrompt(snapshot,generator);
  if(!prompt.qualified)throw new Error("Das aktuelle Suno-Zeichenlimit ist nicht verifiziert. Ein geprüfter Export bleibt gesperrt; der vollständige Arbeitsentwurf ist in der Vorschau lesbar.");
  return `${generatorProfiles[generator].label}\nPROFIL: ${qualifiedProfiles[generator].version}\nSTILPROMPT (${prompt.characters}/${prompt.limit} Zeichen)\n${prompt.text}\n\nBEWUSST ENTFERNTE OPTIONALE TEILE: ${prompt.omitted.join(", ")||"keine"}\n\nLYRICS (eigenes Feld; Fassung prüfen)\n${snapshot.artifacts.lyrics||"Noch kein Entwurf"}\n\nQuelle/Scope: ${prompt.source} · ${prompt.scope}\nKeine automatische Übertragung. Manuell prüfen, bevor du Produktionsfelder befüllst.`;
}
