import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useTranslation } from "../../hooks/useTranslation";
import { storageSize, useStorageLocations, type DiskLocation } from "../../hooks/useStorageLocations";
import "./storageLocations.css";

function Place({ name, location, detail }: { name: string; location?: DiskLocation | null; detail: string }) {
  const {t,language}=useTranslation();
  return <div className="storage-place">
    <dt>{name}</dt>
    <dd>{location && <bdi>{location.path}</bdi>}<small>{detail}</small></dd>
    {location && <dd className="storage-free">{location.availableBytes==null?t("dq_no_free"):t("dq_free",{size:storageSize(location.availableBytes,language)})}</dd>}
  </div>;
}

export function StorageLocations({ chapters }: { chapters: readonly { totalSizeBytes?: number }[] }) {
  const {t,language}=useTranslation();
  const desktop = isTauri();
  const { activeProfileId, managedLibraryProfileId, serverDataPath, mockMode } = useSettingsStore();
  const { data, refetch, isFetching, isError } = useStorageLocations();
  const managed = desktop && !mockMode && managedLibraryProfileId === activeProfileId && serverDataPath;
  const active = data?.runningLibrary;
  const library = managed ? active?.path === managed ? active : { path: managed, availableBytes: null } : null;
  const measured = chapters.filter(c => c.totalSizeBytes && c.totalSizeBytes > 0);
  const bytes = measured.reduce((sum, chapter) => sum + chapter.totalSizeBytes!, 0);
  return <section className="storage-map" aria-labelledby="storage-locations-heading">
    <header><h2 id="storage-locations-heading">{t("dq_title")}</h2>
      {desktop && <button type="button" aria-disabled={isFetching} onClick={() => { if(!isFetching)void refetch() }}>{isFetching ? t("reader_checking") : t("dq_refresh")}</button>}
    </header>
    {desktop && isError && <p role="status">{t("dq_failed")}</p>}
    <dl aria-live="polite" aria-busy={isFetching}>
      <Place name={t(desktop?"dq_pc":"dq_web")}
        location={desktop ? data?.profile : null}
        detail={t(desktop?"dq_pc_note":"dq_web_note")} />
      {!mockMode && (library
        ? <Place name={t(library===active?"dq_managed":"dq_location")} location={library} detail={t("dq_managed_note")} />
        : <Place name={t("dq_server")} detail={t("dq_server_note")} />)}
      {desktop && data?.app && <Place name={t("dq_app")} location={data.app} detail={t("dq_app_note")} />}
    </dl>
    <p>{chapters.length === 0 ? t("dq_no_books") :
      <>{t("dq_books")} <strong>{t(chapters.length===1?"update_chapter":"update_chapters",{count:chapters.length})} · {measured.length === 0 ? t("dq_unknown") :
        measured.length < chapters.length ? t("dq_minimum",{size:storageSize(bytes,language)}) : storageSize(bytes,language)}</strong></>}</p>
  </section>;
}
