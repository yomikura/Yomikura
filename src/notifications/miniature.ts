import {metadataScope,readCover,customCoverStorageKey} from "../api/suwayomi/libraryMetadata";
import type {ProgressBackend} from "../api/suwayomi/backendIdentity";

// Never fetch a remote image for an alert or pass a source URL into the OS.
export async function miniature(book:{backend:ProgressBackend;id:number},desktop:boolean) {
  const {backend,id}=book;
  try{
    let blob:Blob|undefined;
    if(backend.isDemo){
      const name=id===10001?"paper-garden":id===10002?"moonlit-courier":null;
      if(!name)return;
      const url=new URL("demo/"+name+".webp",document.baseURI);
      if(url.origin!==location.origin)return;
      blob=await (await fetch(url,{redirect:"error",signal:AbortSignal.timeout(1500)})).blob();
    }else{
      const scope=metadataScope(backend.serverBaseUrl,backend.libraryId);
      if(!scope)return;
      blob=await readCover(scope,customCoverStorageKey(id)) ??
        await readCover(scope,backend.serverBaseUrl+"/api/v1/manga/"+id+"/thumbnail");
    }
    if(!blob || blob.size>2097152 || !/^image\/(webp|png|jpeg)$/.test(blob.type))return;
    const image=await createImageBitmap(blob,{resizeWidth:64,resizeHeight:96});
    try{
      const canvas=document.createElement("canvas");
      canvas.width=64;canvas.height=96;
      const ctx=canvas.getContext("2d");
      if(!ctx)return;
      ctx.drawImage(image,0,0,64,96);
      return desktop?Array.from(ctx.getImageData(0,0,64,96).data):canvas.toDataURL("image/png");
    }finally{image.close()}
  }catch{return}
}
