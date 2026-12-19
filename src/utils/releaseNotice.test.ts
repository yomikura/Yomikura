import {afterEach,describe,expect,it,vi} from "vitest";
import {day,defer,deferKey,highlights,remaining} from "./releaseNotice";

describe("version-specific release notices",()=>{
  afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});
  it("expires reminders and never suppresses a different release",()=>{
    const values=new Map<string,string>();
    vi.stubGlobal("localStorage",{getItem:(k:string)=>values.get(k),setItem:(k:string,v:string)=>values.set(k,v)});
    vi.useFakeTimers();
    expect(defer("1.2.3","tomorrow")).toBe(true);
    expect(remaining("1.2.3")).toBe(day);
    expect(remaining("1.2.4")).toBe(0);
    vi.advanceTimersByTime(day);
    expect(remaining("1.2.3")).toBe(0);
    expect(defer("1.2.3","skip")).toBe(true);
    expect(remaining("1.2.3")).toBe(Infinity);
    expect(remaining("1.3.0")).toBe(0);
    values.set(deferKey,"bad json");
    expect(remaining("1.2.3")).toBe(0);
  });
  it("keeps notices available if device preferences are unavailable",()=>{
    vi.stubGlobal("localStorage",null);
    expect(defer("2.0.1","skip")).toBe(false);
    expect(remaining("2.0.1")).toBe(0);
  });
  it("uses only real changelog bullets for the illustrated highlights",()=>{
    expect(highlights("")).toEqual([]);
    expect(highlights("Heading\n- **Reader**: Return to your place\n- Downloads\n- Keyboard\n- More"))
      .toEqual([{title:"Reader",detail:"Return to your place"},{title:"Downloads",detail:""},{title:"Keyboard",detail:""}]);
  });
});
