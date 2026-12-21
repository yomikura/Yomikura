(() => {
  const ticket=window.__yomiReference;
  if(!ticket)return;
  const channel=new BroadcastChannel("yomikura-reference-"+ticket);
  const get=id=>document.getElementById(id);
  const stage=document.querySelector("main"), art=document.querySelector("img");
  const status=document.querySelector("[role=status]"), seek=get("seek");
  let copy,page,total,rtl,moving=false,active=false,stale=false,serial=0,url,zoom=0,closed=false;
  const release=()=>{
    art.hidden=true;
    art.removeAttribute("src");
    if(url)URL.revokeObjectURL(url);
    url=undefined;
  };
  const end=()=>{
    if(closed)return;
    closed=true;
    serial++;
    document.body.hidden=true;
    get("title").textContent="";
    get("chapter").textContent="";
    art.alt="";
    release();
    channel.close();
  };
  const exit=()=>{if(!closed)channel.postMessage("close");end()};
  window.addEventListener("yomikura-retire",end,{once:true});
  const resize=value=>{
    zoom=value?Math.min(400,Math.max(25,value)):0;
    art.classList.toggle("wide",zoom>0);
    art.style.setProperty("--size",(zoom||100)+"%");
    get("fit").setAttribute("aria-pressed",String(!zoom));
    get("width").setAttribute("aria-pressed",String(zoom===100));
    get("smaller").disabled=zoom===25;
    get("larger").disabled=zoom===400;
    if(!zoom)stage.scrollTo(0,0);
  };
  const go=(target,again=false)=>{
    if(closed||!copy||target<1||target>total||(!again&&target===page))return;
    if(moving && !active && page)return;
    page=target;
    release();
    get("save-again").hidden=true;
    seek.value=String(page);
    get("number").value=page.toLocaleString(document.documentElement.lang)+" / "+total.toLocaleString(document.documentElement.lang);
    seek.setAttribute("aria-valuetext",get("number").value);
    get("prev").disabled=page===1;
    get("next").disabled=page===total;
    get("retry").hidden=true;
    status.textContent=copy[7];
    stage.setAttribute("aria-busy","true");
    channel.postMessage({index:page-1,seq:++serial});
  };
  const reveal=()=>{
      art.hidden=false;
      status.textContent="";
      stage.setAttribute("aria-busy","false");
      stage.scrollTo(rtl?stage.scrollWidth:0,0);
  };
  const failed=()=>{
    release();
    status.textContent=copy[8];
    stage.setAttribute("aria-busy","false");
    get("retry").hidden=false;
  };
  channel.onmessage=async({data})=>{
    if(closed)return;
    if(data.type==="end"){end();return}
    if(data.type==="start"&&!copy){
      copy=data.labels;
      moving=data.moving;
      get("pages").inert=moving;
      if(moving)get("hint").setAttribute("role","status");
      total=data.total;
      rtl=data.rtl;
      const root=document.documentElement;
      root.lang=data.language;
      root.classList.toggle("light",data.light);
      if(CSS.supports("color",data.accent))root.style.setProperty("--accent",data.accent);
      get("title").textContent=data.title;
      get("chapter").textContent=data.chapter;
      if(!moving)get("hint").textContent=copy[0];
      get("pages").dir=rtl?"rtl":"ltr";
      if(rtl){get("prev").textContent="→";get("next").textContent="←"}
      for(const [id,i] of Object.entries({prev:1,next:2,smaller:3,larger:4,fit:5,width:6,retry:9,exit:10,seek:11})){
        const el=get(id);
        el.setAttribute("aria-label",copy[i]);
        el.title=copy[i];
        if(["fit","width","retry"].includes(id))el.textContent=copy[i];
      }
      get("save-again").textContent=copy[9];
      seek.max=String(total);
      document.body.hidden=false;
      resize(0);go(data.start);stage.focus();
    }else if(moving && data.type==="transferred"){
      active=true;
      reveal();
      get("pages").inert=false;
      get("hint").textContent=copy[12];
    }else if(moving && data.type==="conflict"){
      stale=true;
      get("save-again").hidden=true;
      get("hint").textContent=copy[14];
    }else if(copy && data.seq===serial && !closed){
      if(active && !stale && (data.type==="saved" || data.type==="unsaved")){
        const hint=get("hint");
        const message=data.type==="saved"?copy[12]:copy[13];
        if(hint.textContent!==message)hint.textContent=message;
        get("save-again").hidden=data.type==="saved";
        return;
      }
      if(data.type==="error"){failed();return}
      if(data.type!=="image"||data.index!==page-1||!(data.blob instanceof Blob))return;
      art.src=url=URL.createObjectURL(data.blob);
      const confirm=type=>channel.postMessage({type,seq:serial,index:page-1,receipt:data.receipt});
      try{await art.decode()}catch{
        if(!closed && data.seq===serial){
          failed();
          if(moving)confirm("decode-failed");
        }
        return;
      }
      if(data.seq!==serial||closed)return;
      art.alt=get("number").value;
      // Decode before transferring ownership. Reveal the first frame and
      // enable navigation together so the first key press is never dropped.
      if(!moving || active)reveal();
      if(moving && !stale){
        confirm("shown");
      }
    }
  };
  get("prev").onclick=()=>go(page-1);
  get("next").onclick=()=>go(page+1);
  get("exit").onclick=exit;
  get("save-again").onclick=get("retry").onclick=()=>{stage.focus();go(page,true)};
  get("width").onclick=()=>resize(100);
  get("fit").onclick=()=>resize(0);
  get("smaller").onclick=()=>resize((zoom||100)-25);
  get("larger").onclick=()=>resize((zoom||100)+25);
  seek.oninput=()=>{
    get("number").value=seek.valueAsNumber.toLocaleString(document.documentElement.lang)+" / "+total.toLocaleString(document.documentElement.lang);
    seek.setAttribute("aria-valuetext",get("number").value);
  };
  seek.onchange=()=>go(seek.valueAsNumber);
  document.addEventListener("keydown",e=>{
    if(!copy||e.altKey||e.ctrlKey||e.metaKey||closed)return;
    if(e.key==="Escape"){exit();return}
    if(e.target===seek)return;
    if(e.key==="ArrowLeft"||e.key==="ArrowRight")go(page+((e.key==="ArrowLeft")===rtl?1:-1));
    else if(e.key==="+"||e.key==="=")get("larger").click();
    else if(e.key==="-")get("smaller").click();
    else if(e.key==="0")resize(0);
    else return;
    e.preventDefault();
  });
  window.addEventListener("pagehide",()=>{if(!closed)channel.postMessage("closed");end()});
  channel.postMessage("ready");
})();
