// One parser for validation, quality inspection and byte-preserving revisions.
export type LyricSection = {header:string; body:string; label:string};
export type SectionKind = "verse1"|"verse2"|"verse"|"chorus"|"bridge"|"other";
export function headingLabel(line:string):string|null {
 const bracket=/^\[([^\]\r\n]+)\][ \t]*$/.exec(line);
 const markdown=/^#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
 return (bracket?.[1]??markdown?.[1])?.trim()||null;
}
export function sectionKind(header:string):SectionKind {
 const name=(headingLabel(header.replace(/\r?\n$/,""))??header).trim().toLowerCase();
 if(/^(?:verse|strophe)\s*1$/.test(name))return "verse1";
 if(/^(?:verse|strophe)\s*2$/.test(name))return "verse2";
 if(/^(?:verse|strophe)$/.test(name))return "verse";
 if(/^(?:(?:final|last|letzter)\s+)?(?:chorus|refrain|hook)(?:\s+\d+)?$/.test(name))return "chorus";
 return /^(?:bridge|brücke)$/.test(name)?"bridge":"other";
}
export function lyricSections(lyrics:string):LyricSection[] {
 const headings=[...lyrics.matchAll(/^.*(?:\r?\n|$)/gm)]
  .filter(m=>m[0]&&headingLabel(m[0].replace(/\r?\n$/,""))!==null);
 return headings.map((m,i)=>({header:m[0],label:headingLabel(m[0].replace(/\r?\n$/,""))!,body:lyrics.slice(m.index!+m[0].length,headings[i+1]?.index??lyrics.length)}));
}
export function lyricBody(lyrics:string){return lyrics.split(/\r?\n/).filter(line=>headingLabel(line)===null).join("\n").trim();}
