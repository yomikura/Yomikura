import {promptText} from "../locales/alertPrompts";
import {describe,expect,it} from "vitest";
import {extraReadingCopy,prepareReadingCopy,translate,translations} from "../locales/translations";
import {categories,message} from "./noticeModel";
import type english from "../locales/alerts/en.json";

describe.each(Object.keys(translations))("notifications · %s",language=>{
  it("keeps private alerts generic and formats only verified counts",async()=>{
    await prepareReadingCopy(language);
    const copy=extraReadingCopy(language) as typeof english;
    for(const kind of categories){
      const event={kind,percent:40,done:4,total:10,count:12,books:3};
      expect(message(event,true,copy,language)).toBe(copy.alert_discreet);
      const body=message(event,false,copy,language);
      expect(body).not.toMatch(/undefined|\{\w+\}|alert_/);
      expect(body.length).toBeGreaterThan(0);
    }
    expect(message({kind:"chapters",count:1,books:1},false,copy,language)).toBe(copy.alert_single);
    expect(message({kind:"chapters",count:100,books:1},false,copy,language)).toContain("100+");
    expect(message({kind:"chapters",count:4,books:5},false,copy,language)).toBe(copy.alert_chapters);
    expect(message({kind:"downloadProgress",server:true,done:9,total:8,percent:130},false,copy,language)).toBe(copy.alert_serverProgress);
    expect(message({kind:"downloadProgress",done:4,total:10,percent:40},false,copy,language))
      .toContain(new Intl.NumberFormat(language,{style:"percent"}).format(.4));
    expect(message({kind:"downloadDone",server:true},false,copy,language)).toBe(copy.alert_serverDone);
    expect(message({kind:"downloadDone"},false,copy,language)).toBe(copy.alert_deviceDone);
  });
});

it("always has readable controls for a notification arriving during a cold start",()=>{
  expect(promptText(key=>translate("de",key),"alerts_openPrompt")).toBe("Open this notification?");
  expect(promptText(key=>translate("de",key),"alerts_ask")).toBe("Open the saved chapter?");
  expect(promptText(key=>translate("de",key),"reader_stay_here")).toBe("Stay here");
  expect(promptText(key=>translate("de",key),"alert_read")).toBe("Read now");
  expect(promptText(key=>translate("de",key),"alerts_open")).toBe("Open");
});
