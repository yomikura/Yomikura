import {useId,useLayoutEffect,useMemo,useState} from "react";
import type {Scene,Visit} from "./EmptySpirit";
import {choosePose} from "./poses";
import "./spirit.css";

export default function SpiritIllustration({scene,visit}:{scene:Scene;visit?:Visit}){
  const local=useMemo<Visit>(()=>({}),[]);
  const page=visit??local;
  const [pose,show]=useState(page.pose);
  const [arrive]=useState(!page.pose);
  const id=useId();
  const month=useMemo(()=>new Date().getMonth(),[page]);
  useLayoutEffect(()=>show(choosePose(scene,page)),[page,scene]);
  if(!pose)return null;
  const nap=pose==="nap", peek=pose==="peek", reading=pose==="read" || pose==="trace";
  const rain=pose==="shelter" || pose==="huddle";
  const high=pose==="wave" || pose==="firefly";
  const angle=nap?17:pose==="trace"?-14:peek?-15:high?-10:reading?8:rain?-5:pose==="lens"?11:0;
  const coat="url(#"+id+"fur)", light="url(#"+id+"light)", gold="#ffd69b";
  const eyes=nap?"M-19 1q5 5 11 1M8 2q6 4 11-1":pose==="wave"?"M-18 1q5-7 10 0M8 1q5-7 10 0":"";
  const book=(y:number,flip:boolean)=><g transform={`translate(110 ${y}) scale(${flip?-1:1} 1)`}>
    <path d="M-35 0h68v11h-68q-8-5 0-11" fill="#ffdeab" stroke="#60372f" strokeWidth="1.6"/>
    <path d="M-34 0H36M-34 11H36M-36 1v9" stroke="var(--ribbon)" strokeWidth="3"/>
    <path d="M-28 4H31M-21 7H31" stroke="#c88655" strokeWidth=".7"/>
    <path d="M14 3v14l4-3 4 3V3" fill="var(--fold)"/>
  </g>;
  const stacked=pose==="stack" || peek;
  return <svg key={pose} data-arrive={arrive || undefined} data-pose={pose} viewBox="0 0 200 154" aria-hidden="true" focusable="false" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={id+"fur"} x2=".35" y2="1">
        <stop stopColor="var(--fur-light)"/><stop offset=".48" stopColor="#21191e"/><stop offset="1" stopColor="#100f18"/>
      </linearGradient>
      <radialGradient id={id+"light"}>
        <stop stopColor={gold} stopOpacity=".85"/><stop offset="1" stopColor="var(--glint)" stopOpacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="100" cy="134" rx="79" ry="7" fill="var(--room-accent)" opacity=".14"/>
    <circle cx="104" cy="79" r="65" fill="var(--room-accent)" opacity=".08"/>
    {rain?<g stroke="var(--room-accent)" opacity=".6">{[34,52,71,136,158,172].map((x,i)=><path key={x} d={`M${x} ${18+i%3*17}l-5 12m0 12-4 10`}/>)}</g>:
      <Bookplate month={month}/>}
    {pose==="shelter" && <path d="M105 18L153 114Q160 124 165 114" stroke="#a97241" strokeWidth="4" fill="none"/>}
    <path d="M98 123Q53 147 30 122L15 124Q32 115 22 94L17 98Q14 67 54 56L48 66Q74 58 80 87Q51 73 60 96Q67 109 91 99" fill={coat} stroke="var(--glint)" strokeWidth="1.4"/>
    <path d="M23 84Q31 64 51 59L46 68Q65 62 77 82Q54 68 45 82L47 75Q31 77 23 84" fill="var(--fur-light)"/>
    <path d="M24 102Q32 127 58 125L51 119Q64 125 80 118" fill="none" stroke="var(--glint)" opacity=".45"/>
    <path d="M63 122Q48 96 82 75L118 79Q144 92 137 128Q102 142 63 122" fill={coat} stroke="#18131b" strokeWidth="2"/>
    <path d="M92 81Q58 70 32 91L51 90 45 102Q61 89 92 93" fill="var(--ribbon)"/>
    <path d="M70 80Q54 78 39 88L63 84" fill="var(--fold)"/>
    <g transform={`translate(${nap?108:peek?102:103} ${nap?94:peek?81:rain?76:66}) rotate(${angle})`}>
      <path d="M-30 13Q-41 29 12 29L30 18 26 9Z" fill="var(--ribbon)" stroke="#2a181a" strokeWidth="2"/>
      <path d="M-30 15Q-15 30 21 22" fill="none" stroke="var(--fold)" strokeWidth="4"/>
      <path d="M-32-5Q-43-19-39-47Q-26-44-11-27Q0-31 13-27Q26-43 40-46Q40-22 31-6L37 2 32 3 39 7Q24 20 0 21Q-25 21-39 7L-32 3-37 1Z" fill={coat} stroke="var(--glint)" strokeWidth="1.4"/>
      <path d="M-34-37Q-33-23-29-17L-20-24ZM34-37Q33-23 28-17L20-24Z" fill="var(--fold)" opacity=".6"/>
      <path d="M-14-25Q-2-35 9-28L5-27 11-22Q0-28-14-25" fill="var(--fur-light)"/>
      <path d="M-29-10Q-41-10-45-24L-36-20-37-30Q-26-22-29-10" fill="#ffeac3" stroke="#deb379"/>
      {eyes?<path d={eyes} stroke="#fff1c7" fill="none" strokeWidth="2.2"/>:
        <g transform={`translate(${high?3:0} ${reading?4:high?-3:0})`}>
          {[-1,1].map(s=><g key={s} transform={`scale(${s} 1)`}><circle cx="14" r="14" fill={light} opacity=".5"/>
            <path d={rain?"M7-2Q13 0 19-5Q17 7 7 4Z":peek?"M8-1Q10-8 19-7Q21 6 10 5Z":"M8 5Q6-4 20-7Q20 6 8 5"} fill="#fff4c8"/>
          </g>)}
        </g>}
      <path d="M-2 9H2L0 11Z" fill={gold}/>
    </g>
    {stacked && book(109,false)}
    {book(122,true)}
    {reading && <g><path d="M108 106Q91 90 65 94L72 119Q96 118 108 126Q123 119 146 119L157 94Q130 90 108 106" fill="#ffe4b6" stroke="var(--ribbon)" strokeWidth="3"/>
      <path d="M108 107V124M78 101l21 6M80 106l18 6M119 108l24-7M119 113l21-6" stroke="#ac6d49" strokeWidth="1.6"/></g>}
    <g fill={coat} stroke="#100f18" strokeWidth="1.6">
      <ellipse cx={reading?74:89} cy={reading?110:stacked?104:117} rx="11" ry="7" transform={reading?"rotate(30 74 110)":undefined}/>
      {high?<path d="M124 103Q149 98 147 83C146 66 165 72 161 87Q156 116 129 119Z"/>:
      <ellipse cx={reading?144:128} cy={reading?110:stacked?104:117} rx="11" ry="7" transform={reading?"rotate(-32 144 110)":undefined}/>}
    </g>
    {pose==="trace" && <g>
      <path d="M124 111L154 66Q167 56 163 74L153 89 148 88 148 94Z" fill="#ffe5ac" stroke="#b47437"/>
      <path d="M130 104l27-29" stroke="#b47437" strokeWidth="1.5"/>
      <path d="M117 115l10-2" stroke="var(--ribbon)" strokeWidth="2"/>
    </g>}
    {pose==="wave" && <path d="M152 81l3 4M164 72l4-4M168 83h6" stroke={gold} strokeWidth="3"/>}
    {pose==="lens" && <g><path d="M132 87l21 28" stroke="#764c39" strokeWidth="8"/><circle cx="120" cy="72" r="20" fill="#b9efea22" stroke="#d9a460" strokeWidth="4"/>
      <path d="M104 70q3-12 15-13" fill="none" stroke="white" strokeWidth="2"/></g>}
    {rain && <g><path d="M50 123V95H25V123Z" fill="#ffd98d" stroke="#73452c" strokeWidth="3"/><path d="M19 95Q34 91 37 81Q42 91 56 95ZM21 123H54V129H21Z" fill="var(--ribbon)"/>
      <circle className="glimmer" cx="37" cy="108" r="31" fill={light}/><path d="M36 115Q28 113 38 99Q47 113 36 115" fill="#fff9df"/></g>}
    {pose==="shelter" && <g transform="rotate(-9 104 35)">
      <path d="M35 48Q55 8 102 9Q152 7 174 48Q155 38 139 48Q122 37 103 48Q85 38 67 48Q49 38 35 48" fill="var(--ribbon)" stroke="var(--fold)" strokeWidth="2"/>
      <path d="M67 46Q80 13 102 9Q128 12 139 46M103 45V6" stroke="var(--fold)" strokeWidth="2" fill="none"/>
    </g>}
    {pose==="huddle" && <path d="M134 119Q86 102 80 120Q66 108 42 120Q61 153 134 133L122 128Z" fill={coat} stroke="var(--glint)"/>}
    {pose==="firefly" && <g className="glimmer"><circle cx="156" cy="36" r="29" fill={light}/><path d="M156 23Q156 35 167 36Q156 38 156 50Q155 38 145 36Q155 35 156 23" fill="#fff6d0"/></g>}
  </svg>;
}

// Four miniature bookplates on a calendar cycle. The month is local and
// approximate, with no location lookup or ongoing clock while a page is open.
function Bookplate({month}:{month:number}){
  const season=Math.floor(((month+1)%12)/3);
  const edge="var(--room-accent)", gold="var(--glint)", ink="var(--ribbon)";
  const flower=season===1 && <g fill="var(--fold)" stroke={ink} strokeWidth=".65">
    {[0,72,144,216,288].map(a=><path key={a} transform={"rotate("+a+")"} d="M0 0Q-7-5-3-10L0-8 3-10Q7-5 0 0"/>)}
    <circle r="2.4" fill="#ffdf94"/>
  </g>;
  const maple=season===3 && <g fill={ink}>
    <path d="M0 2-11-2-8-4-13-11-5-8-5-12-2-9 1-19 4-8 8-11 7-6 15-9 10-2 13-1 3 2 5 5-1 3-5 5Z"/>
    <path d="M0 2 1-12M0 2-7-6M0 2 9-4" fill="none" stroke={gold}/>
  </g>;
  return <g data-season={["snow","blossom","chime","maple"][season]} fill={gold}>
    <path d="M9 56Q27 29 64 25M31 36 37 20M44 30 56 36" fill="none" stroke={edge} strokeWidth="1.8"/>
    {season===0?<g>
      <path d="M13 50Q17 38 26 36Q30 27 40 29Q44 22 60 24Q34 31 13 50" fill="#ecf8ff" stroke={edge}/>
      <circle cx="38" cy="19" r="4" fill={ink}/><circle cx="45" cy="18" r="3"/>
      <path className="drift" d="M163 19v25m-11-19 22 13m0-13-22 13m7-16 4 4 4-4m-8 19 4-4 4 4" stroke={edge} strokeWidth="1.7" fill="none"/>
      <circle cx="181" cy="57" r="3"/><circle cx="25" cy="66" r="2"/>
    </g>:season===1?<g>
      <g transform="translate(30 33) rotate(18)">{flower}</g>
      <g transform="translate(49 26) scale(.75)">{flower}</g>
      <path className="drift" fill="var(--fold)" stroke={ink} d="M154 26q13-5 13 6l-4-1-2 4Z M176 50q-9 1-7 10 10-2 7-10"/>
    </g>:season===2?<g>
      <path d="M30 36Q12 39 16 23Q31 25 30 36M44 31Q59 24 62 41Q49 42 44 31" fill={edge}/>
      <g className="drift">
        <path d="M171 12v11m0 15v12" stroke={edge} strokeWidth="1.6"/>
        <path d="M160 38C157 14 185 14 182 38Q171 43 160 38Z" fill="var(--fold)" fillOpacity=".55" stroke={edge} strokeWidth="1.6"/>
        <path d="M164 32q0-5 5-7" stroke="white" strokeWidth="2" fill="none"/>
        <circle cx="171" cy="41" r="3"/>
        <path d="M167 50h9l7 22-10 3Z" fill={ink}/><path d="M172 55l4 13" stroke={gold}/>
      </g>
    </g>:<g>
      <g transform="translate(33 36) rotate(-20)">{maple}</g>
      <g className="drift"><g transform="translate(160 39) rotate(32) scale(.8)">{maple}</g></g>
      <path d="M47 29Q59 21 66 35Q50 41 47 29M180 56q-11 0-9 12 10-3 9-12"/>
    </g>}
  </g>;
}
