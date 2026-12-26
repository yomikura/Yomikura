import { useIdentityCopy } from "../../locales/identity/useIdentityCopy";
import { useEffect, useRef, useState } from "react";
import { YomikuraLibraryIdentityDocument } from "../../api/graphql/generated/graphql";
import { parseLibraryIdentity } from "../../api/suwayomi/libraryIdentity";
import { rememberedLibrary } from "../../api/suwayomi/librarySession";
import { validateServerBaseUrl } from "../../config/server";
import { useSettingsStore, managedProfileId } from "../../stores/useSettingsStore";
import { reviewRemoteRelink, remoteRelinkChoices } from "../../api/suwayomi/remoteLibraryContinuity";
import type { RemoteLibraryMove } from "../../api/suwayomi/remoteLibraryLocations";
import { useFeedback } from "../ui/FeedbackProvider";

// Check one explicitly entered address. Never forward the current sign-in,
// follow a redirect, enroll a new server, or merge data using a marker alone.
function CompareAddress({address}: {address:string}) {
  const { copy } = useIdentityCopy();
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  function cancel() {
    request.current?.abort();
    setBusy(false);
    setMessage("");
  }
  async function compare() {
    const target = validateServerBaseUrl(url);
    if (!target.valid) { setMessage(copy.invalid); return; }
    const other = target.normalizedUrl.replace(/\/+$/, "");
    if (address === other) {setMessage(copy.same); return;}
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const expected = rememberedLibrary(address)?.marker;
      const response = await fetch(other + "/api/graphql", {
        method:"POST", credentials:"omit", cache:"no-store", referrerPolicy:"no-referrer", redirect:"error",
        headers:{"Content-Type":"application/json"},
        signal: AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),
        body: JSON.stringify({query:YomikuraLibraryIdentityDocument,operationName:"YomikuraLibraryIdentity"}),
      });
      const result = await response.json();
      if (!response.ok || result.errors?.length || !expected || expected !== rememberedLibrary(address)?.marker) throw Error();
      const identity = parseLibraryIdentity(result.data);
      if (controller.signal.aborted) return;
      setMessage(!identity ? copy.empty : identity.marker === expected
        ? copy.match
        : copy.different);
    } catch {
      if (!controller.signal.aborted) setMessage(copy.unknown);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <details className="mt-4 text-sm" onToggle={e=>{if(!e.currentTarget.open)cancel();}}>
    <summary className="cursor-pointer font-semibold">{copy.compare}</summary>
    <p className="my-2 text-slate-400">{copy.about}</p>
    <label>{copy.alternate}<input dir="ltr" type="url" className="yomi-field my-2 w-full" value={url}
      autoComplete="off" onChange={e=>{cancel();setUrl(e.target.value);}}/></label>
    <button type="button" className="yomi-button yomi-button-secondary" disabled={!url.trim()}
      onClick={()=>busy ? cancel() : void compare()}>{busy ? copy.cancel : copy.check}</button>
    {message && <p role="status" className="mt-2">{message}</p>}
  </details>;
}

export default function RemoteLibraryRelink({ address, disabled, move, retired, setBusy }: {
  address: string;
  disabled: boolean;
  move?: RemoteLibraryMove;
  retired: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { copy } = useIdentityCopy();
  const { confirm, notify } = useFeedback();
  const [previousAddress, setPreviousAddress] = useState("");
  const [error, setError] = useState("");
  const choices = !move ? remoteRelinkChoices(address) : [];
  const source = move?.to === address ? move.from : choices.includes(previousAddress) ? previousAddress : choices[0];
  const profile = useSettingsStore(state => state.activeProfileId);
  const owner = useSettingsStore(managedProfileId);
  const comparison = !disabled && !move && !retired && profile !== owner
    ? <CompareAddress key={profile+":"+address} address={address}/> : null;
  if (!source && !move && !retired) return comparison;

  const relink = async () => {
    if (!source || disabled) return;
    setBusy(true);
    setError("");
    try {
      const commit = reviewRemoteRelink(source, address);
      if (!await confirm({
        title: copy.moveQ,
        detail: "\u2066" + source + " → " + address + "\u2069\n" + copy.moveInfo,
        confirmLabel: copy.move,
      })) return;
      await commit();
      notify(copy.moved, "success");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : copy.moveError);
    } finally { setBusy(false); }
  };

  return <div className="mt-5 space-y-3 border-t border-white/10 pt-4">
    {comparison}
    <h4 className="text-sm font-semibold">{copy.titleMove}</h4>
    <p className="text-sm text-slate-400">{move?.from === address
      ? copy.finish
      : retired ? copy.retired
      : copy.from}</p>
    {choices.length > 0 && <label className="block text-sm">
      <span>{copy.previous}</span>
      <select dir="ltr" className="yomi-field mt-1 w-full" value={source} disabled={disabled} onChange={(event) => setPreviousAddress(event.target.value)}>
        {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
      </select>
    </label>}
    {source && <button type="button" aria-disabled={disabled} className="yomi-button yomi-button-secondary" onClick={() => void relink()}>
      {move ? copy.resume : copy.move}
    </button>}
    {error && <p className="text-sm" role="alert">{error}</p>}
  </div>;
}
