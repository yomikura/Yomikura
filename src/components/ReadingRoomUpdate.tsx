import { useTranslation } from "../hooks/useTranslation";
import type { UpdateProgress } from "../utils/desktopUpdate";

const steps = ["download","verify","install","restart"] as const;
const headings = ["room_downloading","room_verifying","room_installing","room_restarting"] as const;
const captions = ["room_after","room_signature","room_handoff","room_check_version"] as const;
const labels = ["room_download","room_verify","room_install","room_restart"] as const;
const heights = [18,23,21,17,22,21,24,19,20];

export function ReadingRoomUpdate({progress,version,palette,artwork}:{
  progress?: UpdateProgress; version: string; palette:string; artwork:boolean;
}) {
  const { t, language } = useTranslation();
  const step = steps.indexOf(progress?.step ?? "download");
  const title = t(headings[step]);
  const total = progress?.total;
  const loaded = progress?.loaded ?? 0;
  const percent = step === 0 && total ? Math.floor(1000 * loaded / total) / 10 : undefined;
  const fraction = percent === undefined ? undefined : percent / 100;
  const units = (value:number) => value.toLocaleString(language,{style:"unit",unit:"megabyte", maximumFractionDigits:1,minimumFractionDigits:1});
  const exact = (value:number) => value.toLocaleString(language,{style:"unit",unit:"byte"});
  const bytes = (value:number) => (total && total < 1000000) || (value > 0 && value < 100000) ? exact(value) : units(value/1000000);
  const amount = total ? bytes(loaded)+" / "+bytes(total) : loaded ? bytes(loaded) : "";
  const percentText = fraction?.toLocaleString(language,{style:"percent",maximumFractionDigits:1});
  const base = "identity/sanctuary-"+palette;
  return <div className="update-room" data-art={artwork} data-step={steps[step]}>
    {artwork && <div className="update-scene" aria-hidden="true">
      <img className="release-night" src={base+(palette==="ember"?"":"-dark")+".webp"} alt=""/>
      <img className="release-day" src={base+"-day.webp"} alt=""/>
    </div>}
    <div className="update-page">
      <div className="update-brand"><img src={"identity/logo-"+palette+".webp"} alt=""/>Yomikura<bdi>v{version}</bdi></div>
      <div role="status" aria-atomic="true">
        <p className="update-step">{t("room_step",{current:step+1})}</p>
        <h2 id="release-title">{title}</h2>
        <p>{t(captions[step])}</p>
      </div>
      <div className="update-measure">
        <div className="update-shelf" role="progressbar" aria-label={title} aria-valuenow={percent}
          aria-valuetext={step===0 ? percentText ? percentText+" · "+amount : amount || title : title}>
          {Array.from({length:36},(_,i)=><i key={i} style={{height:heights[i%9]}}
            data-lit={fraction!==undefined && i<Math.floor(fraction*36) || undefined}/>)}
        </div>
        <div className="update-bytes" aria-hidden="true">
          <bdi>{step===0 ? amount || t("offer_preparing") : t(labels[step])}</bdi>
          <strong>{percentText}</strong>
        </div>
      </div>
      <ol>{labels.map((label,i)=><li key={label} aria-current={step===i?"step":undefined} data-past={i<step||undefined}>{t(label)}</li>)}</ol>
      <span id="room-hide-note" className="sr-only">{t("room_background")}</span>
    </div>
  </div>;
}
