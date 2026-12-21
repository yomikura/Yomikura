import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../../hooks/useTranslation";
import type { TranslationKey } from "../../locales/translations";
import "./waiting.css";

export function PageTurn() {
  return <span className="page-turn" aria-hidden="true"><i /></span>;
}

type Shape = "shelf" | "rows" | "chapters" | "book";
export function Waiting({ message, shape, quiet }: {message: TranslationKey; shape?: Shape; quiet?: boolean}) {
  const {t} = useTranslation();
  const label = t(message);
  return <div className="yomi-wait" data-shape={shape}>
    <div className="wait-label" role={quiet ? undefined : "status"} aria-label={quiet ? undefined : label}>
      <PageTurn />{label}
    </div>
    {shape && <div className="wait-layout" aria-hidden="true">
      {Array.from({length:shape==="book"?1:shape==="shelf"?6:4},(_,i)=><div key={i}><i/><span/></div>)}
    </div>}
  </div>;
}

// Only for a user-opened lazy panel. Cancel dismisses the presentation
// request and never interrupts a job. Return focus before the real panel mounts.
export function Opening({message="wait_panel",close}:{message?:TranslationKey;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const {t}=useTranslation();
  // Open after the outgoing menu has restored its trigger. Close before
  // React detaches this node so the browser restores focus synchronously.
  useLayoutEffect(()=>{
    const node=ref.current!;
    return ()=>node.close();
  },[]);
  useEffect(()=>{ref.current?.showModal()},[]);
  return createPortal(<dialog ref={ref} className="wait-dialog" aria-modal="true" aria-label={t(message)}
    onKeyDown={event => {
      event.stopPropagation();
      // A late module can replace this dialog before native cancel fires.
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      close();
    }} onCancel={e=>{e.preventDefault();close();}}>
    <Waiting message={message} quiet/>
    <button type="button" className="yomi-button yomi-button-secondary" onClick={close}>{t("cancel")}</button>
  </dialog>,document.querySelector(".yomi-privacy-content")??document.body);
}

// A count describes items processed, including failures. A checkmark or
// success message belongs to the owning operation after it has reconciled.
export function BatchStatus({ message, done, total }: {
  message: TranslationKey; done: number; total: number;
}) {
  const {t,language}=useTranslation();
  const label=t(message);
  return <div className="batch-status">
    <span role="status">{label}</span>
    <progress value={done} max={total} aria-label={label}/>
    <span aria-hidden="true">{done.toLocaleString(language)} / {total.toLocaleString(language)}</span>
  </div>;
}
