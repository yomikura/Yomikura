import { useTranslation } from "../../hooks/useTranslation";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { removeCopies, type Removal, type LocationChoice } from "./manualRemoval";

export default function RemoveCopies({ review, close }: {review: Removal; close: (removed?: number[]) => void}) {
  const { t } = useTranslation();
  const { notify } = useFeedback();
  const client = useQueryClient();
  const running = useRef<AbortController>();
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);
  const [stopping, setStopping] = useState(false);
  const status = useRef<HTMLDivElement>(null);
  const completed = useRef<number[]>();
  const [progress, setProgress] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const cancel = useRef<HTMLButtonElement>(null);
  const modal = useModalFocus(true, () => { if (!running.current) close(completed.current); }, cancel);
  useLayoutEffect(() => () => running.current?.abort(), []);
  useLayoutEffect(() => {
    if (busy) status.current?.focus();
    else if (errors.length) cancel.current?.focus();
  }, [busy, errors]);
  const device = review.targets.filter(t => t.device).length;
  const server = review.targets.filter(t => t.server).length;
  const submit = async (choice: LocationChoice) => {
    if (running.current || busy || errors.length) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    try {
      const result = await removeCopies(review, choice, controller.signal, name => {
        if (stop.current) return false;
        setProgress(name);
        return true;
      });
      await useDownloadStore.getState().loadCachedChapters();
      if (controller.signal.aborted) return;
      const summary = [
        choice !== "server" && t("copies_localDone", {count:result.deviceCount}),
        choice !== "device" && t("copies_remoteDone", {count:result.serverCount}),
      ].filter(Boolean).join(" · ");
      completed.current = result.removed;
      if (result.failures.length) setErrors([summary, ...result.failures.map(f => (f.name ? "\u2068" + f.name + "\u2069 · " : "") + t(f.reason))]);
      else { notify(summary, "success"); close(result.removed); }
    } catch {
      if (!controller.signal.aborted) setErrors([t("copies_unconfirmed")]);
    } finally {
      running.current = undefined;
      for (const key of ["manga","library","downloads","server-copies","updates","library-insights-device"]) {
        void client.invalidateQueries({queryKey:[key]});
      }
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return createPortal(<div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
    <div {...modal} role="alertdialog" aria-modal="true" aria-labelledby="remove-copy-title" aria-describedby={errors.length ? undefined : "remove-copy-description"}
      className="yomi-surface max-h-[86dvh] w-full max-w-lg space-y-4 overflow-auto p-5">
      <h2 id="remove-copy-title" className="font-display text-2xl">{t(errors.length ? "copies_result" : "copies_title")}</h2>
      {errors.length ? <div role="alert" className="break-words">{errors.map((line,i) => <p key={i}>{line}</p>)}</div> : <>
        <div className="space-y-2 text-sm" id="remove-copy-description">
          <p>{t("copies_guide")}</p>
          {!!server && <p>{t("copies_warn")}</p>}
        </div>
        <ul className="max-h-[28dvh] overflow-auto text-sm">{review.targets.map(item =>
          <li key={item.id} className="break-words border-b border-white/10 py-2"><bdi>{item.mangaTitle}</bdi> · <bdi>{item.name}</bdi>{item.scanlator && <> · <bdi>{item.scanlator}</bdi></>}
            <small className="block text-slate-400">{t(item.device && item.server ? "update_download_both" : item.device ? "dq_device" : "on_server")}</small></li>)}</ul>
      </>}
      <div className="flex flex-wrap justify-end gap-2">
        <button ref={cancel} className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => close(completed.current)}>{t(errors.length ? "copies_close" : "cancel")}</button>
        {!errors.length && <>
          {!!device && <button className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => void submit("device")}>{t("copies_local",{count:device})}</button>}
          {!!server && <button className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => void submit("server")}>{t("copies_remote",{count:server})}</button>}
          {!!device && !!server && <button className="yomi-button yomi-button-primary" disabled={busy} onClick={() => void submit("both")}>{t(review.targets.every(item => item.device && item.server) ? "copies_both" : "copies_all")}</button>}
        </>}
      </div>
      {busy && <div className="space-y-2 text-sm" ref={status} tabIndex={-1}>
        <p role="status" className="break-words">{t(stopping ? "lib_stopping" : "copies_working")} · <bdi>{progress}</bdi></p>
        {review.targets.length > 1 && <button className="yomi-text-link" aria-disabled={stopping} onClick={() => {
          if (!stop.current) { stop.current = true; setStopping(true); }
        }}>{t("copies_stop")}</button>}
      </div>}
    </div>
  </div>, document.querySelector(".yomi-privacy-content") ?? document.body);
}
