import type {Page} from "@playwright/test";

// Render the Desktop-only branches with a stubbed IPC boundary. The actual
// Windows host has a separate qualification pass.
export async function desktopPreview(page:Page,width:number,height:number,themeMode:string,language='en',firstRun=false){
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.route("**/api/graphql",r=>r.abort());
    await page.addInitScript(({mode,language,firstRun})=>{
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        language,mockMode:!firstRun,activeProfileId:"default",serverBaseUrl:"http://127.0.0.1:4567",
        connectionStatus:firstRun?"disconnected":"connected",themeMode:mode,colorPalette:mode==="light"?"forest":"ember"
      }}));
      let token=0;
      const callbacks=new Map<number,()=>void>();
      let destination:number|undefined;
      let pending:string|undefined;
      Object.assign(window,{
        simulateNotice:(name:string)=>{
          const callback=destination && callbacks.get(destination);
          if(!callback || pending)return false;
          pending=name;
          callback();
          return true;
        },
        __TAURI_INTERNALS__:{
          metadata:{currentWindow:{label:"main"},currentWebview:{label:"main"}},
          transformCallback:(fn:()=>void)=>{callbacks.set(++token,fn);return token;},
          unregisterCallback(id:number){callbacks.delete(id)},
          async invoke(cmd:string,args?:{event?:string;handler?:number;dataPath?:string}){
            if(firstRun){
              if(cmd==="plugin:path|resolve_directory")return "C:/Example/";
              if(cmd==="check_java_installed"){
                const attempts=((window as any).setupAttempts??=[]);
                attempts.push(args?.dataPath);
                if(attempts.length>1)throw Error("Permission denied");
                return false;
              }
              if(cmd==="download_and_install_jre")throw Error("Java download failed");
              if(cmd==="open_logs_folder")throw Error("Missing logs");
            }
            if(cmd==="take_desktop_destination"){
              const notification=pending;
              pending=undefined;
              return notification ? {notification} : null;
            }
            if(cmd==="plugin:event|listen" && args?.event==="yomikura-destination-ready"){
              destination=args.handler;
            }
            if(cmd==="get_desktop_preferences")return {preferences:{protectContent:false,requireUnlock:false,closeToTray:false},locked:false};
            if(cmd==="plugin:event|listen")return ++token;
            if(cmd==="notification_permission")return "default";
            return null;
          }
        },
        __TAURI_EVENT_PLUGIN_INTERNALS__:{unregisterListener(){}}
      });
    },{mode:themeMode,language,firstRun});
}
