import {describe,expect,it,vi} from "vitest";
import {choosePose} from "./poses";
import type {Scene,Visit} from "./EmptySpirit";

describe("decorative reading spirit",()=>{
  it("draws once per visit even through re-renders or a temporary remount",()=>{
    const visit:Visit={};
    const initial=choosePose("search",visit,()=>.5);
    const draw=vi.fn(()=>.7);
    expect(choosePose("search",visit,draw)).toBe(initial);
    expect(draw).not.toHaveBeenCalled();
  });
  it("never repeats across consecutive visits and keeps errors calm",()=>{
    const scenes:Scene[]=["shelf","search","journal","offline","quiet","lost"];
    let last="";
    for(const scene of scenes){
      const seen=new Set<string>();
      for(let i=0;i<30;i++){
        const pose=choosePose(scene,{},()=>i%3===0?0:.75);
        expect(pose).not.toBe(last);
        if(scene==="lost")expect(["shelter","huddle"]).toContain(pose);
        seen.add(pose);
        last=pose;
      }
      expect(seen.size).toBeGreaterThanOrEqual(2);
      if(scene!=="lost")expect(seen.has("firefly")).toBe(true);
    }
  });
});
