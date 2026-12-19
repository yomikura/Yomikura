import type {Scene,Visit} from "./EmptySpirit";

const choices:Record<Scene,string[]>={
  shelf:["perch","wave","peek"], search:["lens","peek","trace"],
  journal:["read","nap","perch"], offline:["stack","read","nap"],
  quiet:["nap","read","wave"], lost:["shelter","huddle"],
};

// Last poses are anonymous and live only for this application instance.
const previous = new Map<Scene,string>();
let last="";
export function choosePose(scene:Scene, visit:Visit, random=Math.random) {
  if(visit.pose)return visit.pose;
  const all=choices[scene];
  const eligible=all.filter(p=>p!==last && p!==previous.get(scene));
  const pool=eligible.length?eligible:all.filter(p=>p!==last);
  const rare=scene!=="lost" && last!=="firefly" && previous.get(scene)!=="firefly" && random()<.045;
  last=rare?"firefly":pool[Math.floor(random()*pool.length)];
  previous.set(scene,last);
  return visit.pose=last;
}
