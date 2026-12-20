import {useTranslation} from "../../hooks/useTranslation";
import { useLayoutEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { quickOwner, stageQuickDraft } from "../../app/quickDraft";
import { useFeedback } from "../../components/ui/FeedbackProvider";

export function useCopyTitle() {
  const {t}=useTranslation();
  const { notify } = useFeedback();
  return async (title: string) => {
    try {
      await navigator.clipboard.writeText(title);
      notify(t("detail_copied"), "success");
    } catch {
      notify(t("detail_copy_failed"), "error");
    }
  };
}

export function BookTitle({ title }: {title: string}) {
  const {t}=useTranslation();
  const navigate = useNavigate();
  const copy = useCopyTitle();
  const held = useRef<{ x:number; y:number; timer:number }>();
  const suppress = useRef(false);
  function cancel() {
    if (held.current) window.clearTimeout(held.current.timer);
    held.current = undefined;
  }
  useLayoutEffect(() => {
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [title]);
  return <button type="button" className="room-title" data-tooltip={t("detail_search_hint")}
    onPointerDown={event => {
      cancel();
      suppress.current = false;
      if (!event.isPrimary || event.button !== 0) { suppress.current = true; return; }
      const owner = quickOwner();
      held.current = { x:event.clientX, y:event.clientY, timer:window.setTimeout(() => {
        suppress.current = true;
        if (!document.hidden && owner && owner === quickOwner()) {
          void copy(title);
        }
      }, 500) };
    }}
    onPointerMove={event => {
      if (held.current && Math.hypot(event.clientX-held.current.x, event.clientY-held.current.y)>8) {
        cancel();
        suppress.current = true;
      }
    }}
    onContextMenu={event => { if (held.current || suppress.current) event.preventDefault(); }}
    onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel} onBlur={cancel}
    onClick={event => {
      if (event.detail && (suppress.current || window.getSelection()?.toString())) return;
      navigate("/browse/search", {state: stageQuickDraft(title, quickOwner())});
    }}>{title}</button>;
}
