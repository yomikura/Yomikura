import { useId } from "react";

const skies = {
  ember: ["#602823","#ffad64","#481e22"],
  sakura: ["#c3708a","#ffd9cd","#642e4b"],
  forest: ["#37635c","#ebdc93","#0d3736"],
  moonstone: ["#191d47","#987bba","#222044"],
};

export function PaletteLandscape({ id }: { id: keyof typeof skies }) {
  const gradient = useId();
  const [top, sky, ink] = skies[id];
  return <svg className="prefs-landscape" viewBox="0 0 210 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id={gradient} x2="0" y2="1"><stop stopColor={top}/><stop offset=".78" stopColor={sky}/></linearGradient></defs>
    <path d="M0 0h210v80H0z" fill={`url(#${gradient})`}/>
    <circle cx={id === "moonstone" ? 68 : 124} cy="34" r="16" fill="#fff0c4"/>
    <g fill={ink}>
      <path opacity=".34" d="M0 37l28 8 21-12 35 18 24-11 23 7 19-11 20 8 23-16 17 6v46H0Z"/>
      <path opacity=".63" d="M0 45l22-3 44 19 28-10 45 9 38-13 33 6v27H0Z"/>
      <path d="M0 50l30 6 19 11 40-4 22 6 51-13 20 6 28-17v35H0Z"/>
      {id === "ember" && <path d="M51 15q37 9 74 0l-4 8q-33 6-66 0zm7 19h60v4H58zm12-12h6l-2 48h-7zm31 0h6l3 48h-7zm-16 2h5v12h-5z"/>}
      {id === "sakura" && <><path d="M0 4q55 22 118 11L69 24l41 19-66-21-44-4Z"/>{Array.from({length:54},(_,j)=><circle key={j} cx={j*37%104} cy={j*23%26} r={3+j%6} fill={["#ffe0d8","#efadc2","#c96a87"][j%3]}/>)}</>}
      {id === "moonstone" && <path d="M111 29l47-20-41 20zm-81-6h2v2h-2zm63-8h2v2h-2zm70 16h2v2h-2z" fill="#fff"/>}
      {(id==="forest" || id==="moonstone") && Array.from({length:26},(_,j)=><path key={j} transform={`translate(${j*9} 80) scale(${(.36+j*17%11/16)*Math.abs(12-j)/(id==="forest"?10:16)+.22})`} d="M0-61l-7 27 3-2-10 22 6-3-10 17h36L8-17l6 3-10-22 3 2Z"/>)}
    </g>
  </svg>;
}
