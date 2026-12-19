import {openDeviceDatabase} from "../../api/suwayomi/deviceDatabase";

export type Desk={ open:number[]; closed:number[] };
export type Action={kind:"keep"|"close";id:number}|{kind:"forget"};
export const channel="yomikura-reading-desk";

function parse(value:unknown):Desk {
  if(value===undefined)return {open:[],closed:[]};
  const data=value as Desk;
  if(!data || Object.keys(data).some(k=>k!=="open" && k!=="closed") ||
      !Array.isArray(data.open) || !Array.isArray(data.closed) || data.closed.length>8)throw Error();
  const ids=[...data.open,...data.closed];
  if(ids.some(id=>!Number.isSafeInteger(id) || id<=0) || new Set(ids).size!==ids.length)throw Error();
  return data;
}

// Only explicit desk actions write. Positions, names, and visibility are
// resolved from the active library's history when the panel is opened.
export async function desk(owner:string,current:()=>boolean,action?:Action):Promise<Desk> {
  if(!owner || !current())throw Error();
  const db=await openDeviceDatabase(channel,1,db=>db.createObjectStore("books"));
  try {
    return await new Promise<Desk>((resolve,reject)=>{
      const tx=db.transaction("books",action?"readwrite":"readonly");
      const store=tx.objectStore("books");
      const read=store.get(owner);
      let data:Desk;
      tx.oncomplete=()=>resolve(data);
      tx.onabort=()=>reject(tx.error??Error());
      read.onsuccess=()=>{
        try {
          data=parse(read.result);
          if(!current())throw Error();
          if(!action)return;
          if(action.kind==="forget") data.closed=[];
          else if(action.kind==="keep"){
            data.open=[action.id,...data.open.filter(id=>id!==action.id)];
            data.closed=data.closed.filter(id=>id!==action.id);
          } else if(data.open.includes(action.id)){
            data.open=data.open.filter(id=>id!==action.id);
            data.closed=[action.id,...data.closed].slice(0,8);
          }
          store.put(parse(data),owner);
        }catch{tx.abort()}
      };
    });
  }finally{db.close()}
}
