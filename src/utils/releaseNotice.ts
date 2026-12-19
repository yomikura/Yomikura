// Preferences affect only automatic announcements. A manual check and the
// Settings install path remain available for every current offer.
export const deferKey="yomikura-desktop-release-v1";
export const day=24*60*60*1000;
export type Deferral="tomorrow"|"skip";
export function remaining(version:string,now=Date.now()){
  try {
    const saved=JSON.parse(localStorage.getItem(deferKey)??"null");
    if(!version || saved?.version!==version)return 0;
    if(saved.kind==="skip")return Infinity;
    if(saved.kind==="tomorrow" && Number.isSafeInteger(saved.until) && saved.until<=now+day)
      return Math.max(0,saved.until-now);
  }catch{/* A corrupt preference must not suppress an update. */}
  return 0;
}
export function defer(version:string,kind:Deferral){
  try{
    localStorage.setItem(deferKey,JSON.stringify({version,kind,until:Date.now()+day}));
    return true;
  }catch{return false}
}

// Treat metadata as prose. No HTML, remote media, executable links or commands.
export function highlights(notes:string){
  const rows=notes.split(/\r?\n/).map(line=>line.trim());
  return rows.filter(line=>/^[-*•]\s+\S/.test(line)).slice(0,3).map(line=>{
    const clean=line.replace(/^[-*•]\s+/,"").replace(/\*\*/g,"").replace(/`/g,"");
    const parts=clean.split(/\s+[—–]\s+|:\s+/);
    const title=parts.shift()||clean;
    return {title,detail:parts.join(" · ")};
  });
}
