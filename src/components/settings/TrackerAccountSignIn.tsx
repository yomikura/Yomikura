import { useTrackerCopy } from "../../locales/tracker/useTrackerCopy";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { openTrackerAuthorization, secureTrackerConnection, trackerLoginMethod, trackerSignIn, validateTrackerReply, type TrackerAccount } from "../../api/suwayomi/trackerLogin";
import { withTrackingLock } from "../../api/suwayomi/trackingCoordination";
import { isTauri } from "../../stores/useSettingsStore";

const attemptTime = 10 * 60 * 1000;


export default function TrackerAccountSignIn({ backend, account, profileId, onCancel, onConfirmed }: {
  backend: ProgressBackend; account: TrackerAccount; profileId: string; onCancel: () => void; onConfirmed: () => void;
}) {
  const { labels, named } = useTrackerCopy();
  const signInError = labels.failedLogin;
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const session = useRef<AbortController>();
  const method = trackerLoginMethod(account.id);
  const supported = (window.isSecureContext || isTauri()) && secureTrackerConnection(backend);
  useEffect(() => () => session.current?.abort(), []);

  async function openBrowserSignIn() {
    session.current?.abort();
    const controller = new AbortController(), { signal } = controller;
    session.current = controller;
    setLink(""); setError(""); setBusy(true);
    const authorize = trackerSignIn(backend, profileId, signal);
    let expired: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setTimeout> | undefined;
    let channel: BroadcastChannel | undefined;
    const finished = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
    signal.addEventListener("abort", () => {
      clearTimeout(expired);
      clearTimeout(poll);
      channel?.close();
    }, { once: true });
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, "0")).join("");
    let claimed = false;
    const receive = async (answer: unknown) => {
      const reply = validateTrackerReply(answer, account.id, nonce);
      if (!reply || signal.aborted || claimed) return;
      claimed = true;
      clearTimeout(expired);
      channel?.postMessage("received");
      setLink(""); setBusy(true);
      try {
        if (reply.denied || !reply.value) { setError(labels.cancelled); return; }
        await authorize.oauth(account.id, reply.value);
        if (!signal.aborted) onConfirmed();
      } catch {
        if (!signal.aborted) setError(signInError);
      } finally {
        if (!signal.aborted) setBusy(false);
        controller.abort();
      }
    };
    try {
      expired = setTimeout(() => { setLink(""); setError(labels.timeout); controller.abort(); }, attemptTime);
      // Stock Suwayomi can replace MyAnimeList's verifier in a tracker status
      // query. Keep Yomikura's progress retries out of the browser exchange.
      await withTrackingLock(backend, async () => {
        const provider = await authorize.getAuthorization(account);
        const desktop = isTauri();
        if (!desktop && typeof BroadcastChannel !== "function") throw new Error();
        let returnPage = new URL("tracker-return.html", document.baseURI);
        if (desktop) {
          const { invoke } = await import("@tauri-apps/api/core");
          signal.throwIfAborted();
          const address = await invoke<string>("begin_tracker_callback", { nonce, trackerId: account.id });
          const cancel = () => { void invoke("cancel_tracker_callback", { nonce }).catch(() => undefined); };
          if (signal.aborted) { cancel(); return; }
          signal.addEventListener("abort", cancel, { once: true });
          returnPage = new URL(address);
          const collect = async () => {
            if (signal.aborted || claimed) return;
            try {
              await receive(await invoke("take_tracker_callback", { nonce }));
              if (!signal.aborted && !claimed) poll = setTimeout(() => void collect(), 500);
            } catch {
              if (!signal.aborted) { setLink(""); setError(signInError); controller.abort(); }
            }
          };
          poll = setTimeout(() => void collect(), 500);
        } else {
          signal.throwIfAborted();
          channel = new BroadcastChannel("yomikura-tracker-" + nonce);
          channel.onmessage = (event) => { void receive(event.data); };
        }
        setLink(openTrackerAuthorization(account.id, provider, returnPage, nonce));
        setBusy(false);
        await finished;
      });
    } catch {
      if (!signal.aborted) { setError(signInError); controller.abort(); }
    } finally {
      if (session.current === controller) setBusy(false);
    }
  }

  async function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget, fields = new FormData(form);
    const controller = new AbortController();
    session.current?.abort(); session.current = controller;
    form.reset(); setBusy(true); setError("");
    try {
      await trackerSignIn(backend, profileId, controller.signal).credentials(account.id, String(fields.get("username") ?? "").trim(), String(fields.get("password") ?? ""));
      if (!controller.signal.aborted) onConfirmed();
    } catch {
      if (!controller.signal.aborted) setError(signInError);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="mt-3 w-full space-y-3 border-t border-white/10 pt-3" aria-label={named("region",account.name)}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }}>
    {!supported ? <p className="text-xs text-slate-400">{labels.secure}</p>
      : !method ? <p className="text-xs text-slate-400">{labels.manage}</p>
      : method === "credentials" ? <form className="space-y-3" onSubmit={(event) => void submitCredentials(event)}>
      <label className="block text-xs">{labels.user}<input dir="auto" className="yomi-field mt-1 w-full" name="username" autoComplete="username" required maxLength={320} readOnly={busy} /></label>
      <label className="block text-xs">{labels.password}<input className="yomi-field mt-1 w-full" name="password" type="password" autoComplete="current-password" required maxLength={1024} readOnly={busy} /></label>
      <button type="submit" className="yomi-button yomi-button-primary" aria-disabled={busy}>{named("connect", account.name)}</button>
    </form> : <>
      {link ? <>
        <a className="yomi-button yomi-button-primary" href={link} target="_blank" rel="noopener noreferrer">{named("browser",account.name)}</a>
        <p className="text-xs text-slate-400">{labels.finish}</p>
      </> : <>
        {account.isLoggedIn && account.isTokenExpired && <p className="text-xs text-slate-400">
          {labels.replaceScope}
        </p>}
        <button type="button" className="yomi-button yomi-button-primary" aria-disabled={busy}
          onClick={() => { if (!busy) void openBrowserSignIn(); }}>{account.isLoggedIn && account.isTokenExpired ? labels.replace : labels.prepare}</button>
      </>}
    </>}
    {busy && <p role="status" className="text-xs text-slate-400">{labels.checking}</p>}
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    <button type="button" className="yomi-text-link text-xs" onClick={onCancel}>{labels.cancelLogin}</button>
  </section>;
}
