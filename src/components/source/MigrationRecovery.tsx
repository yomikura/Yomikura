import { useTranslation } from "../../hooks/useTranslation";
import { useMigrationCopy } from "../../locales/migration/useMigrationCopy";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { createGraphqlClient } from "../../api/graphql/client";
import { migrationChanged, migrationScope, receiptsFor, retireReceipt, editionDigest, withMigrationLock, type Receipt } from "./migrationJournal";

export default function MigrationRecovery() {
  const backend=useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const auth=useDesktopAuthRevision();
  const scope=backend && (backend.libraryId || backend.isDemo) ? migrationScope(backend,profile) : "";
  const { t, language } = useTranslation();
  type Snapshot = Pick<Receipt, "token" | "stage" | "updated" | "scope"> & { auth: number };
  const [result, setResult] = useState<Snapshot & (
    { checked: false } | { checked: true; original: boolean; destination: boolean }
  )>();
  const current = (row: Receipt) => result?.token === row.token && result.auth === auth &&
    result.scope === scope && row.scope === scope && result.stage === row.stage && result.updated === row.updated;
  const [busy,setBusy]=useState(false);
  const {data,refetch,isError}=useQuery({queryKey:["migration-recovery",scope,auth],queryFn:()=>receiptsFor(scope),enabled:!!scope,staleTime:0});
  useEffect(()=>{
    const refresh=()=>{if(scope)void refetch();};
    window.addEventListener(migrationChanged,refresh);
    return ()=>window.removeEventListener(migrationChanged,refresh);
  },[refetch,scope]);
  const { copy, stages } = useMigrationCopy(isError || !!data?.length);
  if (!backend || !scope || !data?.length) return isError ? <p role="alert">{copy.readError}</p> : null;
  const check=async(row:Receipt,archive=false)=>{
    const guard=()=>{
      if(scope!==row.scope || !isSelectedLibrary(backend) || useSettingsStore.getState().activeProfileId!==profile ||
         currentAuthRevision()!==auth)throw Error();
    };
    const snapshot: Snapshot = { token: row.token, stage: row.stage, updated: row.updated, scope, auth };
    setBusy(true);
    try {
      await withMigrationLock(backend,async()=>{
        guard();
        if(!backend.isDemo)await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        guard();
        const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId},backend.isDemo?"demo":"live");
        const [source,target]=await Promise.all([row.source,row.target].map(async id=>
          (await sdk.GetMigrationManga({id},undefined,AbortSignal.timeout(15000))).manga));
        if(await editionDigest(source,target)!==row.editions || typeof source.inLibrary!=="boolean" || typeof target.inLibrary!=="boolean")throw Error();
        if(!backend.isDemo)await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        guard();
        // Verify the same two observed membership values even if the interface language changes.
        if(archive && !navigator.locks) throw Error();
        if (archive && result?.checked && current(row) &&
            result.original === source.inLibrary && result.destination === target.inLibrary) {
          await retireReceipt(row);await refetch();setResult(undefined);
        } else setResult({ ...snapshot, original: source.inLibrary, destination: target.inLibrary, checked: true });
      });
    } catch { setResult({ ...snapshot, checked: false }); }
    finally {setBusy(false);}
  };
  return <section className="yomi-surface mb-4 space-y-3 p-4 text-sm">
    <h3 className="font-semibold">{copy.recovery}</h3>
    <p>{copy.reviewBoth}</p>
    {data.map(row=><div className="space-y-2 border-t border-white/10 pt-3" key={row.token}>
      <p>{row.mode === "copy" ? copy.copyMode : copy.replaceMode} · {stages[row.stage]} · {t(row.selected === 1 ? "chapter_list_one" : "chapter_list_many", { count: row.selected })} · {new Date(row.updated).toLocaleString(language)}</p>
      <button type="button" className="yomi-text-link" disabled={busy} onClick={()=>void check(row)}>{copy.checkBoth}</button>
      {result && current(row) && <div role="status"><p>{result.checked ? <>
          {t("edition_original")} {result.original ? copy.inLibrary : copy.outside} · {t("edition_target")} {result.destination ? copy.inLibrary : copy.outside}
        </> : copy.verifyError}</p>
        {result.checked && <><p>{copy.membershipHint}</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <Link className="yomi-text-link" to={"/manga/"+row.source}>{t("edition_original")} #{row.source}</Link>
            <Link className="yomi-text-link" to={"/manga/"+row.target}>{t("edition_target")} #{row.target}</Link>
            {navigator.locks ? <button type="button" disabled={busy} className="yomi-button yomi-button-secondary" onClick={()=>void check(row,true)}>{copy.dismiss}</button> : <p>{copy.locks}</p>}
          </div></>}
      </div>}
    </div>)}
  </section>;
}
