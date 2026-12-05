export type ForgeSceneProps = { state: "idle" | "thinking" };
// Stable scene boundary: a later animated NPC can replace this SVG without changing the dialogue contract.
export default function ForgeScene({state}:ForgeSceneProps){
  return <div className="smith-scene" data-scene-state={state} aria-hidden="true">
    <div className="smith-rune">S / 04</div>
    <svg viewBox="0 0 500 340" fill="none"><defs><radialGradient id="ember"><stop stopColor="#ff8c30" stopOpacity=".3"/><stop offset="1" stopColor="#ff7300" stopOpacity="0"/></radialGradient><linearGradient id="anvil" x2="0" y2="1"><stop stopColor="#858271"/><stop offset="1" stopColor="#24271f"/></linearGradient></defs>
      <circle cx="250" cy="185" r="150" fill="url(#ember)"/><path d="M114 270V125a136 136 0 0 1 272 0v145M139 270V129a111 111 0 0 1 222 0v141" stroke="#5f5239" strokeWidth="2"/><path d="M163 270V133a87 87 0 0 1 174 0v137" stroke="#5f5239" strokeDasharray="2 9"/>
      <path d="M140 214h231l-28 29h-62l-10 36h32v15H194v-15h30l-11-36h-43l-30-29Z" fill="url(#anvil)" stroke="#9d957b" strokeOpacity=".6"/><path d="M140 214h231" stroke="#ffb66a" strokeWidth="3"/>
      <path d="m240 183 67-100 13 9-67 100-13-9Z" fill="#78604a"/><path d="m285 76 18-27 57 38-18 27-57-38Z" fill="#555b4b" stroke="#b4b5a1"/><path d="m300 58 54 36" stroke="#ff9147"/>
      <path d="m224 191-8-13m36 9 8-17m-26 26 2-29m-24 44-20-9m74 7 18-10" stroke="#ff9b4b" strokeWidth="2"/><path d="M95 295h310" stroke="#75654b"/>
    </svg><div className="smith-scene-caption"><span>THE SONGSMITH</span><span>GESCHICHTEN → KLANG</span></div>
  </div>;
}
