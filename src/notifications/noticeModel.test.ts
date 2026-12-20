import english from "../locales/alerts/en.json";
import {describe,expect,it} from "vitest";
import {DEFAULT_CHAPTER_NOTICES as clock} from "../stores/chapterNoticePreferences";
import {canSend,categories,defaults,group,message,parseChoices,percentage} from "./noticeModel";

describe("system notification policy",()=>{
  const enabled={...defaults,enabled:true};
  it("opts in per device and ignores malformed preferences",()=>{
    expect(parseChoices(null)).toEqual(defaults);
    expect(parseChoices('{"enabled":"true","background":0,"private":null}')).toEqual(defaults);
    expect(parseChoices("{")).toEqual(defaults);
    expect(canSend("test",defaults,clock,false,true)).toBe(false);
    expect(canSend("test",enabled,clock,false,true)).toBe(true);
    expect(canSend("test",enabled,clock,true,false)).toBe(false);
  });
  it.each(categories)("enforces category and privacy for %s",kind=>{
    const choices={...enabled,[kind]:true};
    expect(canSend(kind,{...enabled,[kind]:false},clock,false,false)).toBe(false);
    expect(canSend(kind,choices,clock,false,false)).toBe(true);
    expect(canSend(kind,choices,clock,false,true)).toBe(false);
    expect(canSend(kind,{...choices,background:false},clock,false,true)).toBe(true);
    expect(canSend(kind,choices,clock,true,false)).toBe(false);
    expect(message({kind,percent:52,run:9776,server:true},true,english,"en")).toBe("Open Yomikura to review activity.");
  });
  it("uses a half-open local interval across midnight",()=>{
    const quiet={...clock,quietFrom:"22:00",quietUntil:"06:00"};
    for(const hour of [0,5,6,21,22,23]){
      expect(canSend("backup",enabled,quiet,false,false,new Date(2026,6,1,hour))).toBe(hour>=6 && hour<22);
    }
    expect(canSend("backup",enabled,{...quiet,quietFrom:"06:00"},false,false)).toBe(true);
  });
  it("coalesces progress and terminal events without mixing queues",()=>{
    expect(group({kind:"libraryProgress"})).toBe(group({kind:"libraryError"}));
    expect(group({kind:"downloadProgress"})).toBe(group({kind:"downloadDone"}));
    expect(group({kind:"downloadProgress",server:true})).not.toBe(group({kind:"downloadProgress"}));
    expect(percentage(0,0)).toBeUndefined();
    expect(percentage(NaN,10)).toBeUndefined();
    expect(percentage(1,3)).toBe(33);
    expect(percentage(3,2)).toBe(100);
  });
});
