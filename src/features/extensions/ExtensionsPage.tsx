import { useExtensionCopy } from "../../locales/extensions/useExtensionCopy";
import "./extensionStages.css";
import {EmptySpirit} from "../../components/spirit/EmptySpirit";
import type {ExtensionStage} from "./extensionLifecycle";
import {useBookListView} from "../../app/BookNavigation";
import { BatchStatus, Waiting } from "../../components/ui/Waiting";
import { LibraryCover } from "../../components/library/LibraryCover";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useState, useMemo, useEffect, useRef } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Download,
  EyeOff,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { ExtensionVerificationError, performVerifiedExtensionAction, type VerifiedExtensionResult } from "./extensionLifecycle";
import { useExtensionUpdates } from "./useExtensionUpdates";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";

type ExtensionAction = {
  pkgName: string;
  name: string;
  restricted: boolean;
  action: "install" | "uninstall" | "update";
};

type StatusMessage = {
  kind: "success" | "error";
  title: string;
  detail?: string;
  subject?: Pick<ExtensionAction, "name" | "restricted">;
  results?: { pkgName: string; name: string; restricted: boolean; outcome: string }[];
};

const ALL_LANG_FILTER = "__all__";

export default function ExtensionsPage() {
  const { t, language } = useTranslation();
  const { copy, message } = useExtensionCopy();
  const searchField = useRef<HTMLInputElement>(null);
  const updateResult = ({ extension, outcome }: VerifiedExtensionResult) => {
    const name = extension?.versionName || "—";
    if (outcome === "recovered") return message("restored", { name });
    if (outcome === "unchanged") return message("unchanged", { name });
    return message("version", { name }) + (extension?.hasUpdate ? " · " + copy.another : "");
  };
  const { confirm } = useFeedback();
  const { serverBaseUrl, showNsfw, setShowNsfw, mockMode } = useSettingsStore();
  const queryClient = useQueryClient();
  const [{searchInput,langFilter,visibleLimit},setBrowse]=useBookListView({searchInput:"",langFilter:ALL_LANG_FILTER,visibleLimit:100});
  const [activeExtensionPkgs, setActiveExtensionPkgs] = useState<Map<string, ExtensionAction["action"]>>(() => new Map());
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const location=useLocation();
  const view = searchParams.get("view") ?? "all";
  const { data, isLoading, isFetching, isError, refetch, outdated: outdatedExtensions, queryKey, backend, canCheck, refreshCatalog: checkCatalog } = useExtensionUpdates();


  const sdk = useMemo(() => {
    const cleanUrl = serverBaseUrl.replace(/\/$/, "");
    return createGraphqlClient(`${cleanUrl}/api/graphql`, { libraryId: backend?.libraryId ?? null }, mockMode ? "demo" : "live");
  }, [serverBaseUrl, mockMode, backend?.libraryId]);

  const [stages,setStages]=useState(new Map<string,ExtensionStage>());
  const reportStage=(pkg:string)=>(stage:ExtensionStage)=>setStages(previous=>new Map(previous).set(pkg,stage));
  // Reuse the verified readback while the next item is in flight. Avoid
  // overwriting a newer catalogue or changing publisher metadata.
  const reflectUpdate=(result:VerifiedExtensionResult)=>{
    const row=result.extension;
    if(!backend || !isSelectedLibrary(backend) || result.outcome!=="changed" || !row?.isInstalled)return;
    const before=data?.extensions.nodes.find(item=>item.pkgName===row.pkgName);
    if(!before || before.extensionStore?.indexUrl!==row.extensionStore?.indexUrl)return;
    const from=String(before.versionCodeLong), to=String(row.versionCodeLong);
    if(!/^\d{1,19}$/.test(from) || !/^\d{1,19}$/.test(to) || BigInt(to)<=BigInt(from))return;
    queryClient.setQueryData<typeof data>(queryKey,old=>{
      if(!old || !old.extensions.nodes.includes(before))return undefined;
      const nodes=old.extensions.nodes.map(item=>item!==before ? item : {...item,
        versionName:row.versionName,versionCodeLong:row.versionCodeLong,hasUpdate:row.hasUpdate});
      return {...old,extensions:{...old.extensions,nodes}};
    });
  };

  const markExtensionBusy = (pkgName: string, action?: ExtensionAction["action"]) => {
    if(!action)setStages(previous=>{const next=new Map(previous);next.delete(pkgName);return next});
    setActiveExtensionPkgs((current) => {
      const next = new Map(current);
      if (action) next.set(pkgName, action);
      else next.delete(pkgName);
      return next;
    });
  };

  const invalidateExtensionData = () => {
    queryClient.invalidateQueries({ queryKey: ["extensions"] });
    queryClient.invalidateQueries({ queryKey: ["sources"] });
    queryClient.invalidateQueries({ queryKey: ["all-sources"] });
    queryClient.invalidateQueries({ queryKey: ["installed-ext-langs"] });
    queryClient.invalidateQueries({ queryKey: ["extension-health"] });
  };

  const { mutate: refreshCatalog, isPending: refreshingCatalog } = useMutation({
    mutationFn: async () => {
      const result = await checkCatalog();
      if (result.refreshError) throw new Error(result.refreshError);
      return result;
    },
    onMutate: () => {
      setStatusMessage(null);
    },
    onSuccess: (result) => {
      const syncedCount = result.extensions.nodes.length;
      setStatusMessage({
        kind: "success",
        title: copy.refreshed,
        detail: message("total", { count: syncedCount }),
      });
      invalidateExtensionData();
    },
    onError: (error) => {
      setStatusMessage({
        kind: "error",
        title: copy.refreshError,
        detail: getErrorMessage(error, t),
      });
    },
  });

  const { mutate: toggleInstall } = useMutation({
    mutationFn: async ({ pkgName, action }: ExtensionAction) => {
      if (!backend || !canCheck || !isSelectedLibrary(backend)) throw new Error(copy.reconnect);
      const result=await performVerifiedExtensionAction(sdk, pkgName, action, { isCurrent: () => isSelectedLibrary(backend),onStage:reportStage(pkgName) });
      // Keep the catalogue snapshot from the start of this operation.
      if(action==="update")try { reflectUpdate(result); } catch { /* catalogue refresh below */ }
      return result;
    },
    onMutate: ({ pkgName, action }) => {
      markExtensionBusy(pkgName, action);
      setStatusMessage(null);
    },
    onSuccess: (result, variables) => {
      const isInstalled = result.extension?.isInstalled ?? (variables.action !== "uninstall");
      setStatusMessage({
        kind: result.outcome === "recovered" ? "error" : "success",
        title:
          result.outcome === "recovered"
            ? copy.recovered
            : result.outcome === "unchanged" ? copy.checked
            : variables.action === "update" ? copy.updated
            : isInstalled
              ? copy.added
              : copy.removed,
        subject: variables,
        detail: variables.action === "update" ? updateResult(result) : undefined,
      });
      invalidateExtensionData();
    },
    onError: (error, variables) => {
      setStatusMessage({
        kind: "error",
        title:
          variables.action === "update"
            ? copy.updateFail
            : variables.action === "install"
              ? copy.addFail
              : copy.removeFail,
        subject: variables,
        detail: error instanceof ExtensionVerificationError ? error.message : getErrorMessage(error, t),
      });
      invalidateExtensionData();
    },
    onSettled: (_result, _error, variables) => {
      markExtensionBusy(variables.pkgName);
    },
  });

  const extensions = useMemo(() => {
    return data?.extensions?.nodes?.filter((n): n is NonNullable<typeof n> => n != null) || [];
  }, [data]);

  const [checked, setChecked] = useState(0);
  const stop=useRef(false);
  const [stopping,setStopping]=useState(false);
  const { mutate: updateAllExtensions, isPending: updatingAll, variables: batch } = useMutation({
    mutationFn: async (extensionsToUpdate: typeof outdatedExtensions) => {
      const results: NonNullable<StatusMessage["results"]> = [];
      let updated = 0, unchanged = 0, recovered = 0, unverified = 0;
      for (const extension of extensionsToUpdate) {
        // Never interrupt the server while it may be replacing a package.
        // Stop only before the next independent request.
        if(stop.current)break;
        try {
          if (!backend || !canCheck) throw new ExtensionVerificationError(copy.reconnect);
          const result = await performVerifiedExtensionAction(sdk, extension.pkgName, "update", {
            isCurrent: () => isSelectedLibrary(backend), onStage:reportStage(extension.pkgName),
          });
          try { reflectUpdate(result); } catch { /* catalogue refresh below */ }
          if (result.outcome === "changed") updated += 1;
          if (result.outcome === "unchanged") unchanged += 1;
          if (result.outcome === "recovered") recovered += 1;
          results.push({ pkgName: extension.pkgName, name: extension.name, restricted: !!extension.isNsfw, outcome: updateResult(result) });
        } catch (error) {
          unverified += 1;
          results.push({ pkgName: extension.pkgName, name: extension.name, restricted: !!extension.isNsfw,
            outcome: error instanceof ExtensionVerificationError ? error.message : copy.unverified });
        }
        setChecked(results.length);
      }
      return { results, updated, unchanged, recovered, unverified, remaining:extensionsToUpdate.length-results.length };
    },
    onMutate: (extensionsToUpdate) => {
      stop.current=false;setStopping(false);
      setChecked(0);
      setStatusMessage(null);
      extensionsToUpdate.forEach((ext) => markExtensionBusy(ext.pkgName, "update"));
    },
    onSuccess: (result) => {
      const hasProblems = result.unverified > 0 || result.recovered > 0;
      setStatusMessage({
        kind: hasProblems ? "error" : "success",
        title: hasProblems ? copy.batchAttention : result.remaining ? t("ext_stopped") : copy.batchDone,
        detail: message("summary", {
          updated: result.updated, unchanged: result.unchanged, recovered: result.recovered, unverified: result.unverified,
        }) + (result.remaining?" · "+t("ext_untouched",{count:result.remaining}):""),
        results: result.results,
      });
      invalidateExtensionData();
    },
    onError: (error) => {
      setStatusMessage({
        kind: "error",
        title: copy.batchFailed,
        detail: getErrorMessage(error, t),
      });
    },
    onSettled: (_result, _error, extensionsToUpdate) => {
      extensionsToUpdate.forEach((ext) => markExtensionBusy(ext.pkgName));
    },
  });

  const extensionCounts = useMemo(() => {
    const hiddenByNsfw = extensions.filter((ext) => ext.isNsfw).length;
    const installed = extensions.filter((ext) => ext.isInstalled).length;
    const knownTotal = data?.extensions?.totalCount ?? extensions.length;

    return {
      hiddenByNsfw: showNsfw ? 0 : hiddenByNsfw,
      total: knownTotal,
      installed,
    };
  }, [data, extensions, showNsfw]);

  const languages = useMemo(() => {
    const langs = new Set<string>();
    extensions.forEach(ext => ext.lang && langs.add(ext.lang));
    return [ALL_LANG_FILTER, ...Array.from(langs).sort()];
  }, [extensions]);

  const filteredExtensions = useMemo(() => {
    return extensions.filter(ext => {
      if (view === "installed" && !ext.isInstalled) return false;
      if (view === "updates" && !(ext.isInstalled && ext.hasUpdate)) return false;
      if (!showNsfw && ext.isNsfw) return false;
      if (langFilter !== ALL_LANG_FILTER && ext.lang !== langFilter) return false;
      if (searchInput) {
        const query = searchInput.toLowerCase();
        return ext.name.toLowerCase().includes(query) || ext.pkgName.toLowerCase().includes(query);
      }
      return true;
    }).sort((a, b) => {
      // Pending updates lead; the rest stays in installed/alphabetical order.
      const aPending = a.isInstalled && a.hasUpdate, bPending = b.isInstalled && b.hasUpdate;
      if (aPending !== bPending) return aPending ? -1 : 1;
      if (a.isInstalled && !b.isInstalled) return -1;
      if (!a.isInstalled && b.isInstalled) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [extensions, searchInput, showNsfw, langFilter, view]);

  const displayName = ({ name, restricted }: Pick<ExtensionAction, "name" | "restricted">) =>
    restricted && !showNsfw ? t("ext_hiddenName") : name;
  const shown = filteredExtensions.slice(0, visibleLimit);
  const outsideList = outdatedExtensions.length - shown.filter(ext => ext.isInstalled && ext.hasUpdate).length;
  const allLabel = message("updateAll", { count: outdatedExtensions.length });
  const filtersActive = !!searchInput || langFilter !== ALL_LANG_FILTER;

  return (
    <div className="room-catalog min-h-screen bg-transparent pb-24">
      {/* Header */}
      <div className="lg:sticky lg:top-0 z-20 border-b border-white/5 bg-ink-950/95 px-4 py-4 backdrop-blur-xl sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col gap-4">
          <div className="room-extension-head flex items-center justify-between">
            <div><span className="yomi-eyebrow">{t("discover")}</span><h1 className="yomi-workspace-title mt-1"><Box aria-hidden="true" />{t("extensions")}</h1></div>
            <div className="flex items-center gap-2">
              {outdatedExtensions.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateAllExtensions(outdatedExtensions)}
                  disabled={updatingAll || activeExtensionPkgs.size > 0 || refreshingCatalog || !canCheck}
                  className="yomi-button yomi-button-secondary disabled:cursor-not-allowed disabled:opacity-60"
                  aria-label={allLabel}
                  aria-describedby={!updatingAll && outsideList > 0 ? "extension-update-scope" : undefined}
                >
                  <RefreshCw aria-hidden="true" className="h-4 w-4" />
                  <span className="hidden sm:inline">
                    {allLabel}
                  </span>
                  <span className="sm:hidden">{outdatedExtensions.length.toLocaleString(language)}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => refreshCatalog()}
                disabled={refreshingCatalog || updatingAll || activeExtensionPkgs.size > 0 || !canCheck}
                aria-label={copy.refresh}
                className="yomi-button yomi-button-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {refreshingCatalog ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">{copy.refresh}</span>
              </button>
              <Link
                to="/extensions/repos"
                aria-label={copy.stores}
                className="yomi-button yomi-button-secondary"
              >
                <Settings className="h-4 w-4" />
                <span className="hidden sm:inline">{t("extension_stores")}</span>
              </Link>
            </div>
          </div>

          <div className="room-extension-tabs flex flex-wrap gap-2" role="group" aria-label={copy.list}>
            {[["all", copy.all], ["installed", message("installed", { count: extensionCounts.installed })], ["updates", message("updates", { count: outdatedExtensions.length })]].map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} className={`yomi-button ${view === value ? "yomi-button-primary" : "yomi-button-secondary"} min-h-8 text-xs`} onClick={() => setSearchParams((current) => { const next = new URLSearchParams(current); if (value === "all") next.delete("view"); else next.set("view", value); return next; }, { replace: true,state:{editView:location.key} })}>{label}</button>)}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 min-w-0 extension-query">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                type="text"
                ref={searchField}
                dir="auto"
                aria-label={copy.search}
                placeholder={copy.search + "…"}
                value={searchInput}
                onChange={(e) => setBrowse({searchInput:e.target.value,visibleLimit:100})}
                className="yomi-field py-2"
              />
            </div>
            <div className="flex items-center gap-3">
              <ThemedSelect
                aria-label={copy.filter}
                value={langFilter}
                onValueChange={(value) => setBrowse({langFilter:value,visibleLimit:100})}
                className="yomi-field w-auto px-3 py-2"
              >
                {languages.map(lang => (
                  <option key={lang} value={lang}>{lang === ALL_LANG_FILTER ? copy.languages : lang === "all" ? copy.multi : lang.toUpperCase()}</option>
                ))}
              </ThemedSelect>
              <button
                onClick={() => setShowNsfw(!showNsfw)}
                aria-label={showNsfw ? copy.hideAdult : copy.showAdult}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  showNsfw 
                    ? "bg-red-500/10 text-red-400 border-red-500/20" 
                    : "bg-ink-900 text-slate-400 border-white/5 hover:bg-white/5"
                }`}
              >
                <EyeOff className="h-4 w-4" />
                <span className="hidden sm:inline">18+</span>
              </button>
            </div>
          </div>

          {!isLoading && !isError && extensions.length > 0 && (
            <div className="room-extension-totals flex flex-wrap gap-2 text-xs font-medium text-slate-400">
              <span>{message("matching", { count: filteredExtensions.length })}</span>
              {showNsfw ? <span>{copy.shown}</span> : extensionCounts.hiddenByNsfw > 0 &&
                <span>{message("hidden", { count: extensionCounts.hiddenByNsfw })}</span>}
              <span>{message("total", { count: extensionCounts.total })}</span>
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto p-4 sm:p-6">
        {updatingAll && !!batch?.length && <div className="mb-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          {batch[checked] && <p role="status" className="mb-1 text-sm"><bdi>{batch[checked].isNsfw && !showNsfw ? t("ext_hiddenName") : batch[checked].name}</bdi> · {t(`ext_${stages.get(batch[checked].pkgName)??"check"}`)}</p>}
          {checked+1<batch.length && <button className="yomi-text-link text-sm" type="button"
            aria-disabled={stopping} onClick={()=>{stop.current=true;setStopping(true)}}>
            {t(stopping?"ext_stopping":"ext_stop")}</button>}
          </div>
          <BatchStatus message="wait_extension_batch" done={checked} total={batch.length}/>
        </div>}
        {!updatingAll && outdatedExtensions.length > 0 && (
          <section aria-label={copy.pending} className="yomi-commandbar mb-5 flex flex-wrap items-center gap-2 p-4">
            {outsideList > 0 && <p className="font-semibold" id="extension-update-scope">
              {message("scope", { count: outsideList })}
            </p>}
            <p className="text-sm text-slate-400">{copy.manual}</p>
          </section>
        )}
        {canCheck && extensions.length>0 && data?.refreshError && !statusMessage && <p role="status" className="yomi-alert mb-4 text-sm text-slate-300">{t("ext_check_failed")}</p>}
        {statusMessage && (
          <div
            role={statusMessage.kind === "error" ? "alert" : "status"}
            className={`yomi-alert mb-4 ${
              statusMessage.kind === "error"
                ? "border-red-500/25 bg-red-500/10 text-red-100"
                : "border-yomi-jade/25 bg-yomi-jade/10 text-yomi-jade"
            }`}
          >
            {statusMessage.kind === "error" ? (
              <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">{statusMessage.title}</p>
              {(statusMessage.subject || statusMessage.detail) && (
                <p className="mt-1 break-words text-sm text-slate-300">
                  {statusMessage.subject && <bdi>{displayName(statusMessage.subject)}</bdi>}
                  {statusMessage.subject && statusMessage.detail && " · "}{statusMessage.detail}
                </p>
              )}
              {statusMessage.results && <ul className="mt-2 max-h-56 space-y-1 overflow-auto text-sm text-slate-300">
                {statusMessage.results.map(item =>
                  <li key={item.pkgName}><strong><bdi>{displayName(item)}</bdi></strong> · {item.outcome}</li>)}
              </ul>}
            </div>
          </div>
        )}

        {!canCheck && !data ? (
          <p role="status" className="yomi-route-empty">{t("library_check_connection")}</p>
        ) : isLoading ? (
          <Waiting message="wait_extensions" shape="rows"/>
        ) : isError ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center text-slate-400">
            <p role="alert">{copy.loadError}</p>
            {canCheck && <button type="button" className="yomi-button yomi-button-secondary mt-3" onClick={()=>void refetch()}>{t("retry")}</button>}
          </div>
        ) : extensions.length === 0 ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center text-center text-slate-400 space-y-4">
            <Box className="h-12 w-12 opacity-50" />
            {data?.refreshError || !canCheck ? (
              !statusMessage && <p role="status">{t(canCheck?"ext_check_failed":"library_check_connection")}</p>
            ) : <>
              <p className="text-lg text-slate-300">{t("ext_empty")}</p>
              {data?.hasStore===false && <>
                <p>{t("ext_no_store")}</p>
                <Link to="/extensions/repos" className="yomi-button yomi-button-secondary">{t("extension_stores")}</Link>
              </>}
            </>}
          </div>
        ) : view==="updates" && !outdatedExtensions.length && statusMessage?.kind!=="error" &&
            !!data?.checkedAt && !data.refreshError && !refreshingCatalog && !isFetching && !updatingAll &&
            !activeExtensionPkgs.size && canCheck && extensionCounts.installed>0 &&
            extensions.every(item=>!item.isInstalled || !!item.extensionStore && !item.isObsolete) ? (
          <div className="extension-ready">
            <EmptySpirit scene="quiet"/>
            <h2>{t("ext_current")}</h2>
            <p>{t("ext_asof")}</p>
            <button type="button" className="yomi-button yomi-button-secondary" onClick={()=>setSearchParams({view:"installed"},{replace:true})}>{t("ext_installed")}</button>
          </div>
        ) : filteredExtensions.length === 0 ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 text-center text-slate-400">
            <p role="status">{copy.noMatch}</p>
            {filtersActive && <button type="button" className="yomi-text-link" onClick={() => {
              setBrowse({ searchInput: "", langFilter: ALL_LANG_FILTER, visibleLimit: 100 });
              searchField.current?.focus();
            }}>{copy.clear}</button>}
          </div>
        ) : (
          <div className="yomi-catalog extension-catalog">
            {shown.map(ext => {
              const isCardBusy = activeExtensionPkgs.has(ext.pkgName);
              const action = updatingAll
                ? batch?.[checked]?.pkgName === ext.pkgName ? "update" : undefined
                : activeExtensionPkgs.get(ext.pkgName);
              const step=action ? stages.get(ext.pkgName)??"check" : undefined;
              const queued=updatingAll && !step && isCardBusy && !stages.has(ext.pkgName);

              return (
                <div key={ext.pkgName} className="yomi-catalog-item" aria-busy={!!action}>
                  <div className="extension-emblem" data-step={step}>
                    {step && <svg className="animate-spin" viewBox="0 0 48 48" aria-hidden="true">
                      <circle cx="24" cy="24" r="22"/><circle cx="24" cy="24" r="22"/>
                    </svg>}
                  <div className="yomi-catalog-icon">
                    {ext.iconUrl ? (
                      <LibraryCover cache={false} loading="lazy"
                        src={ext.iconUrl.startsWith("http") ? ext.iconUrl : `${serverBaseUrl.replace(/\/$/, "")}${ext.iconUrl}`}
                        alt=""
                        className="h-full w-full object-cover"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                      />
                    ) : (
                      <Box className="h-6 w-6 text-slate-500" />
                    )}
                  </div>
                  </div>
                  <div className="yomi-catalog-copy">
                    <div className="flex items-center gap-2">
                      <bdi className="font-semibold text-slate-200">{ext.name}</bdi>
                      {ext.isNsfw && (
                        <span className="rounded bg-red-500/20 px-1 py-0.5 text-xs font-bold text-red-400">18+</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                      <span>{ext.lang === "all" ? copy.multi : ext.lang?.toUpperCase()}</span>
                      <span>•</span>
                      <span>v{ext.versionName}</span>
                      {(step || queued) && <span className="extension-stage" key={step}>{t(step ? `ext_${step}` : "ext_queued")}</span>}
                      {ext.contentWarning === "MIXED" && <span className="yomi-chip">{copy.mixed}</span>}
                      {ext.isObsolete && <span className="yomi-chip">{t("ext_obsolete")}</span>}
                    </div>
                    <p className="mt-1 text-xs text-slate-400"><bdi>{ext.extensionStore?.name || copy.unknown}</bdi></p>
                  </div>
                  <div className="extension-controls">
                  {ext.isInstalled && ext.hasUpdate && (
                    <button
                      onClick={() => toggleInstall({ pkgName: ext.pkgName, name: ext.name, restricted: !!ext.isNsfw, action: "update" })}
                      disabled={isCardBusy || updatingAll || !canCheck}
                      aria-label={message("updateName", { name: ext.name })}
                      className="yomi-button yomi-button-secondary min-h-8 px-2.5 disabled:opacity-60"
                      data-tooltip={t("offer_open")}
                    >
                      <RefreshCw aria-hidden="true" className="h-3 w-3" />
                      <span>{t("offer_open")}</span>
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      if (ext.isInstalled && !(await confirm({ title: message("removeName", { name: ext.name }) + (language === "zh" || language === "ja" ? "？" : "?"), detail: copy.removeHint, confirmLabel: copy.remove, danger: true }))) return;
                      toggleInstall({ pkgName: ext.pkgName, name: ext.name, restricted: !!ext.isNsfw, action: ext.isInstalled ? "uninstall" : "install" });
                    }}
                    disabled={isCardBusy || updatingAll || !canCheck}
                    className={`yomi-utility-button ${
                      ext.isInstalled
                        ? "danger"
                        : ""
                    } disabled:cursor-not-allowed disabled:opacity-60`}
                    data-tooltip={ext.isInstalled ? copy.remove : copy.install}
                    aria-label={message(ext.isInstalled ? "removeName" : "installName", { name: ext.name })}
                  >
                    {ext.isInstalled ? <Trash2 className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                  </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!isLoading && !isError && filteredExtensions.length > 100 && <div className="mt-6 flex flex-wrap items-center justify-between gap-4"><p className="text-xs text-slate-400">{message("range", { count: shown.length, total: filteredExtensions.length })}</p>{visibleLimit < filteredExtensions.length && <button className="yomi-button yomi-button-secondary" onClick={() => setBrowse({visibleLimit:visibleLimit+100})}>{copy.more}</button>}</div>}
      </div>
    </div>
  );
}
