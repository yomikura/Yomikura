import { useStoresCopy } from "../../locales/stores/useStoresCopy";
import { Waiting } from "../../components/ui/Waiting";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, CheckCircle2, Github, Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { getRepositorySnapshot, readRepositorySnapshots, saveRepositorySnapshot, validateExtensionRepositoryUrl } from "./extensionRepo";
import { trackerExternalUrl } from "../../api/suwayomi/trackingActions";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { useTranslation } from "../../hooks/useTranslation";
import { verifyLibraryIdentity } from "../../api/suwayomi/libraryIdentity";
import { discardExternalOpen, useExternalOpen } from "../../app/externalOpen";

const LEGACY_KEIYOUSHI_URLS = new Set([
  "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.json",
  "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
  "https://github.com/keiyoushi/extensions/raw/repo/index.pb",
]);
const KEIYOUSHI_STORE_URL = "https://raw.githubusercontent.com/keiyoushi/extensions/repo/repo.json";
type Message = { kind: "success" | "info" | "error"; text: string };

export default function ReposPage() {
  const { confirm } = useFeedback();
  const { copy, message } = useStoresCopy();
  const { t } = useTranslation();
  const { connectionStatus } = useSettingsStore();
  const backend = useProgressBackend();
  const connected = !!backend && (backend.isDemo || connectionStatus === "connected" && !!backend.libraryId);
  const queryClient = useQueryClient();
  const [repoUrl, setRepoUrl] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [statusMessage, setStatusMessage] = useState<Message | null>(null);
  const invitation = useExternalOpen((request) => request?.kind === "store" ? request : null);
  const sdk = useMemo(() => backend && createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const storesKey = ["extension-stores", backend?.key, backend?.libraryId] as const;
  const readStores = async () => {
    if (!backend || !sdk) throw new Error("Connect a library first.");
    const data = await sdk.GetExtensionStores();
    if (backend.libraryId && !backend.isDemo) await verifyLibraryIdentity(backend.serverBaseUrl, { marker: backend.libraryId });
    if (!isSelectedLibrary(backend)) throw new Error("The selected library changed.");
    return data;
  };
  const storesQuery = useQuery({ queryKey: storesKey, queryFn: readStores, enabled: connected });
  const stores = storesQuery.data?.extensionStores?.nodes?.filter(Boolean) ?? [];
  const repositories = stores.map((store) => store.indexUrl);
  const scopedSnapshot = backend?.libraryId ? getRepositorySnapshot(localStorage, backend.serverBaseUrl, backend.libraryId) : null;
  const recoverable = [...new Set(scopedSnapshot?.repositories.map((address) => LEGACY_KEIYOUSHI_URLS.has(address)
    ? KEIYOUSHI_STORE_URL : address) ?? [])].filter((address) => !repositories.includes(address));
  const earlier = backend && !backend.isDemo ? [...new Set(readRepositorySnapshots(localStorage)
    .filter((entry) => entry.serverBaseUrl === backend.serverBaseUrl && entry.libraryId !== backend.libraryId)
    .flatMap((entry) => entry.repositories))] : [];
  const hasLegacyKeiyoushi = repositories.some((url) => LEGACY_KEIYOUSHI_URLS.has(url));
  const hasCurrentKeiyoushi = repositories.includes(KEIYOUSHI_STORE_URL) || stores.some((store) => store.name === "Keiyoushi" && !store.isLegacy && Boolean(store.signingKey));

  useEffect(() => {
    const nodes = storesQuery.data?.extensionStores?.nodes;
    if (backend?.libraryId && nodes?.length && isSelectedLibrary(backend)) {
      const saved = getRepositorySnapshot(localStorage, backend.serverBaseUrl, backend.libraryId)?.repositories ?? [];
      saveRepositorySnapshot(localStorage, backend.serverBaseUrl, backend.libraryId, [...saved, ...nodes.map((store) => store.indexUrl)]);
    }
  }, [backend, storesQuery.data]);

  const refreshData = () => {
    queryClient.invalidateQueries({ queryKey: ["extension-stores"] });
    queryClient.invalidateQueries({ queryKey: ["extensions"] });
    queryClient.invalidateQueries({ queryKey: ["installed-ext-langs"] });
    queryClient.invalidateQueries({ queryKey: ["all-sources"] });
  };

  const changeStore = useMutation({
    mutationFn: async ({ indexUrl, mode }: { indexUrl: string; mode: "add" | "remove" }) => {
      if (!connected || !backend || !sdk || !isSelectedLibrary(backend)) throw new Error("Reconnect before changing stores.");
      if (mode === "add") await sdk.AddExtensionStore({ input: { indexUrl } }, undefined, AbortSignal.timeout(20000)).catch(() => undefined);
      else await sdk.RemoveExtensionStore({ input: { indexUrl } }, undefined, AbortSignal.timeout(20000)).catch(() => undefined);
      const data = await readStores();
      const addresses = data.extensionStores.nodes.map((store) => store.indexUrl);
      if (mode === "remove" && data.extensionStores.totalCount > addresses.length) throw new Error("The store list is incomplete.");
      if (addresses.includes(indexUrl) !== (mode === "add")) throw new Error("Suwayomi did not confirm the store change.");
      if (backend.libraryId) {
        const saved = getRepositorySnapshot(localStorage, backend.serverBaseUrl, backend.libraryId)?.repositories ?? [];
        const kept = mode === "remove" ? saved.filter((address) => address !== indexUrl) : saved;
        saveRepositorySnapshot(localStorage, backend.serverBaseUrl, backend.libraryId, [...kept, ...addresses]);
      }
      queryClient.setQueryData(storesKey, data);
      const catalog = mode === "add" && isSelectedLibrary(backend)
        ? await sdk.FetchExtensionCatalog({ input: {} }, undefined, AbortSignal.timeout(20000)).catch(() => null) : null;
      return catalog?.fetchExtensions?.extensions.length;
    },
    onSuccess: (count, { mode }) => {
      setRepoUrl("");
      setStatusMessage(mode === "remove" ? { kind: "success", text: copy.removed }
        : count === undefined ? { kind: "error", text: copy.partial }
        : { kind: "success", text: message("added", { count }) });
    },
    onError: () => setStatusMessage({ kind: "error", text: copy.failed }),
    onSettled: refreshData,
  });
  const busy = restoring || changeStore.isPending || !connected;

  const addValidatedStore = async (value: string) => {
    const validation = validateExtensionRepositoryUrl(value);
    if (!validation.valid) return setStatusMessage({ kind: "error", text: copy[validation.issue] });
    if (repositories.includes(validation.url)) return setStatusMessage({ kind: "info", text: copy.duplicate });
    if (!(await confirm({ title: t("trust_store_title", { host: validation.host }), detail: t("trust_store_hint"), confirmLabel: t("trust_and_add"), cancelLabel: t("cancel") }))) return;
    if (!backend || !isSelectedLibrary(backend)) return setStatusMessage({ kind: "error", text: copy.changed });
    changeStore.mutate({ indexUrl: validation.url, mode: "add" });
  };
  const addKeiyoushi = async () => {
    if (!(await confirm({ title: hasLegacyKeiyoushi ? copy.upgradeTitle : copy.useTitle, detail: hasLegacyKeiyoushi ? copy.upgradeHint : copy.trust, confirmLabel: hasLegacyKeiyoushi ? copy.upgrade : t("trust_and_add") }))) return;
    changeStore.mutate({ indexUrl: KEIYOUSHI_STORE_URL, mode: "add" });
  };
  const restoreSnapshot = async () => {
    if (!scopedSnapshot || !backend || !isSelectedLibrary(backend)) return;
    const addresses = recoverable.map(validateExtensionRepositoryUrl).flatMap((result) => result.valid ? [result.url] : []);
    if (!addresses.length || !await confirm({ title: copy.restoreTitle, detail: `${copy.earlierHint}\n\n${addresses.join("\n")}`, confirmLabel: copy.restore })) return;
    setRestoring(true);
    const unresolved: string[] = [];
    let restored = 0;
    try {
      for (const indexUrl of addresses) {
        if (!isSelectedLibrary(backend)) return;
        try {
          const count = await changeStore.mutateAsync({ indexUrl, mode: "add" });
          restored += 1;
          if (count === undefined) unresolved.push(indexUrl);
        } catch { unresolved.push(indexUrl); }
      }
      setStatusMessage(unresolved.length ? { kind: "error", text: `${message("unresolved", { count: restored })} ${unresolved.join(", ")}` }
        : { kind: "success", text: message("restored", { count: restored }) });
    } finally { setRestoring(false); }
  };

  return <div className="room-catalog min-h-screen bg-transparent pb-24">
    <div className="lg:sticky lg:top-0 z-20 border-b border-white/5 bg-ink-950/95 px-4 py-4 backdrop-blur-xl sm:px-6"><div className="mx-auto flex max-w-3xl items-center gap-3"><Link to="/extensions" className="yomi-utility-button" aria-label={t("back_to_extensions")}><ArrowLeft /></Link><div><span className="yomi-eyebrow">{t("extensions")}</span><h1 className="yomi-workspace-title mt-1">{t("extension_stores")}</h1></div></div></div>
    <div className="mx-auto max-w-3xl space-y-8 p-6 sm:p-10">
      {invitation && <section className="yomi-content-surface space-y-2 p-4" aria-labelledby="store-invitation-title">
        <h2 id="store-invitation-title" className="font-semibold">{t("store_invitation")}</h2>
        {invitation.url ? <>
          <p className="break-all">{invitation.url}</p>
          <p className="text-sm text-slate-400">{connected
            ? t("store_invitation_hint")
            : t("store_invitation_connect")}</p>
        </> : <p role="alert">{t("store_invitation_invalid")}</p>}
        <div className="flex flex-wrap gap-2">
          {invitation.url && <button type="button" className="yomi-button yomi-button-primary" disabled={busy} onClick={() => {
            discardExternalOpen(invitation);
            void addValidatedStore(invitation.url!);
          }}>{t("review_store_invitation")}</button>}
          <button type="button" className="yomi-button yomi-button-secondary" onClick={() => discardExternalOpen(invitation)}>{t("cancel")}</button>
        </div>
      </section>}
      <div className="yomi-commandbar flex-col items-start gap-2"><h2 className="text-xl font-semibold text-slate-100">{copy.intro}</h2><p className="max-w-2xl text-sm leading-6 text-slate-400">{copy.hint}</p></div>
      {statusMessage?.kind === "info" ? <p role="status" className="text-sm text-slate-300">{statusMessage.text}</p> : statusMessage && <div role={statusMessage.kind === "error" ? "alert" : "status"} className={`yomi-alert ${statusMessage.kind === "error" ? "border-red-500/25 bg-red-500/10 text-red-100" : "border-yomi-jade/25 bg-yomi-jade/10 text-yomi-jade"}`}>{statusMessage.kind === "error" ? <AlertCircle /> : <CheckCircle2 />}<span>{statusMessage.text}</span></div>}
      {storesQuery.isSuccess && recoverable.length > 0 && <div className="yomi-alert border-amber-400/25 bg-amber-400/10"><AlertCircle className="text-amber-300" /><div className="min-w-0 flex-1"><strong className="block text-amber-100">{copy.saved}</strong><p className="mt-1 text-slate-300">{copy.restoreHint}</p></div><button className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => void restoreSnapshot()}>{copy.review}</button></div>}
      {!!earlier.length && <details className="yomi-surface p-4"><summary>{copy.earlier}</summary><p className="my-2 text-sm text-slate-400">{copy.earlierHint}</p><ul className="break-all text-sm">{earlier.map((address) => <li key={address}>{address}</li>)}</ul></details>}
      {!hasCurrentKeiyoushi && <div className="yomi-commandbar flex-col p-5 sm:flex-row"><div><h3 className="flex items-center gap-2 font-semibold text-slate-100"><Github className="text-[rgb(var(--yomi-signature))]" />Keiyoushi</h3><p className="mt-1 text-sm text-slate-400">{hasLegacyKeiyoushi ? copy.upgradeHint : copy.communityStore}</p></div><button onClick={() => void addKeiyoushi()} disabled={busy} className="yomi-button yomi-button-primary whitespace-nowrap">{hasLegacyKeiyoushi ? copy.upgrade : copy.use}</button></div>}
      <p id="store-address-help" className="text-sm text-slate-400">{copy.addressHint}</p>
      <form onSubmit={(event) => { event.preventDefault(); void addValidatedStore(repoUrl); }} className="flex flex-col gap-3 sm:flex-row"><input type="url" aria-label={copy.address} aria-describedby="store-address-help" dir="ltr" placeholder="https://example.com/repo.json" value={repoUrl} onChange={event => { setRepoUrl(event.target.value); if (statusMessage?.kind === "info") setStatusMessage(null); }} required className="yomi-field flex-1" /><button type="submit" disabled={busy || !repoUrl.trim()} className="yomi-button yomi-button-secondary px-6">{busy ? <Loader2 className="animate-spin" /> : <Plus />}{copy.add}</button></form>
      <section className="space-y-4"><h2 className="yomi-section-label">{copy.configured}</h2>{storesQuery.isLoading ? <Waiting message="wait_store" shape="rows"/> : storesQuery.isError ? <div role="alert">{t("wait_stores_error")} <button type="button" className="yomi-button yomi-button-secondary" onClick={()=>void storesQuery.refetch()}>{t("retry")}</button></div> : !stores.length ? <div className="yomi-route-empty"><div><Github /><h2>{copy.empty}</h2><p>{t("ext_no_store")}</p></div></div> : <div className="yomi-surface">{stores.map((store) => <div key={store.indexUrl} className="flex items-center justify-between gap-4 border-b border-white/5 px-4 py-4 last:border-0"><div className="min-w-0"><div className="flex items-center gap-2"><strong className="text-sm text-slate-200">{store.name}</strong>{store.badgeLabel && <span className="yomi-chip">{store.badgeLabel}</span>}{store.isLegacy && <span className="yomi-chip text-amber-300">{copy.legacy}</span>}</div><span className="mt-1 block truncate font-mono text-xs text-slate-400">{store.indexUrl}</span><span className="mt-1 flex items-center gap-1.5 text-xs text-slate-400"><ShieldCheck className="h-3.5 w-3.5" />{store.signingKey ? `${copy.key} ${store.signingKey.slice(0, 12)}…${store.signingKey.slice(-8)}` : copy.noKey}</span><div className="mt-3 flex flex-wrap gap-4 text-xs">{trackerExternalUrl(store.contactWebsite) && <a className="yomi-text-link" href={trackerExternalUrl(store.contactWebsite)} target="_blank" rel="noopener noreferrer">{copy.site}</a>}{trackerExternalUrl(store.contactDiscord) && <a className="yomi-text-link" href={trackerExternalUrl(store.contactDiscord)} target="_blank" rel="noopener noreferrer">{copy.community}</a>}<button className="yomi-text-link" onClick={async () => { try { await navigator.clipboard.writeText(store.indexUrl); setStatusMessage({ kind: "success", text: copy.copied }); } catch { setStatusMessage({ kind: "error", text: copy.copyFailed }); } }}>{copy.copy}</button></div></div><button onClick={async () => { if (await confirm({ title: message("removeTitle", { name: store.name }), detail: copy.removeHint, confirmLabel: copy.remove, danger: true })) changeStore.mutate({ indexUrl: store.indexUrl, mode: "remove" }); }} disabled={busy} className="yomi-utility-button danger" aria-label={message("removeNamed", { name: store.name })}><Trash2 /></button></div>)}</div>}</section>
    </div>
  </div>;
}
