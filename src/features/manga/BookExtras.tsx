import {useTranslation} from "../../hooks/useTranslation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isMetadataSnapshot, markMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { Star } from "lucide-react";
import { Link } from "react-router-dom";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { libraryInventoryKey } from "../../api/suwayomi/backendIdentity";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchAllLibrary } from "../../api/library/fetchAllLibrary";
import { normalizeLibraryText } from "../library/libraryMetadataSearch";

type Book = { id: number; title: string; author?: string | null; genre?: string[] };

export function relatedBooks<T extends Book>(book: Book, library: T[]) {
  const genres = new Set(book.genre?.map(normalizeLibraryText).filter(Boolean));
  const author = normalizeLibraryText(book.author ?? "");
  return library.flatMap(other => {
    if (other.id === book.id || normalizeLibraryText(other.title) === normalizeLibraryText(book.title)) return [];
    const shared = [...new Set(other.genre?.filter(g => genres.has(normalizeLibraryText(g))))];
    const creator = author && normalizeLibraryText(other.author ?? "") === author;
    const score = shared.length + (creator ? 3 : 0);
    return score ? [{other, score, reason:creator ? other.author : shared.slice(0,2).join(" · ")}] : [];
  }).sort((a,b) => b.score-a.score || a.other.id-b.other.id).slice(0,5);
}

export default function BookExtras({displayKey, backend, book}: {displayKey:string; backend:ProgressBackend; book:Book}) {
  const {t}=useTranslation();
  const {activeProfileId, serverBaseUrl, experience, updateExperience, connectionStatus} = useSettingsStore();
  const copies = useDownloadStore(s => s.cachedChapters);
  const [open, setOpen] = useState(false);
  const stars = experience.bookDisplay[displayKey]?.stars ?? 0;
  const rate = (stars: number) => updateExperience(current => ({ bookDisplay: {
    ...current.bookDisplay, [displayKey]: {...current.bookDisplay[displayKey], stars: stars || undefined},
  }}));
  const library = useQuery({
    queryKey: libraryInventoryKey(serverBaseUrl, backend.isDemo, backend.libraryId, activeProfileId),
    enabled: open, retry: false, staleTime:60000, structuralSharing:false,
    queryFn: async ({signal}) => {
      const sdk = createGraphqlClient(backend.serverBaseUrl+"/api/graphql", {libraryId:backend.libraryId ?? null,signal},backend.isDemo?"demo":"live");
      const nodes = await fetchAllLibrary(sdk,{inLibrary:{equalTo:true}},signal);
      const value = {mangas:{nodes}};
      return isMetadataSnapshot(nodes) ? markMetadataSnapshot(value) : value;
    },
  });
  const saved = new Set(experience.downloadedOnly ? copies.map(c => c.mangaId) : []);
  const related = open && library.data ? relatedBooks(book,library.data.mangas.nodes.filter(b => !experience.downloadedOnly || b.downloadCount > 0 || saved.has(b.id) || String(b.sourceId) === "0")) : [];
  return <div className="my-4 space-y-3">
    <div role="group" aria-label={t("detail_device_rating")} className="room-rating flex flex-wrap items-center gap-1">
      <span className="mr-2 text-sm text-slate-400">{t("detail_rating")}</span>
      {[1,2,3,4,5].map(n => <button key={n} className="grid h-9 w-8 place-items-center rounded-lg hover:bg-white/10"
        aria-label={n===1?t("detail_star"):t("detail_stars",{n})} aria-pressed={stars===n} onClick={() => rate(n)}>
        <Star className="h-4 w-4" fill={n<=stars?"currentColor":"none"} style={{color:n<=stars?"rgb(var(--yomi-signature))":"var(--text-muted)"}}/>
      </button>)}
      {!!stars && <button className="yomi-text-link text-xs" aria-label={t("detail_clear_rating")} onClick={()=>rate(0)}>{t("detail_clear")}</button>}
    </div>
    <button className="yomi-text-link text-sm" aria-expanded={open} onClick={()=>setOpen(!open)}>{t("detail_related")}</button>
    {open && (library.isPending ? <p role="status">{t("detail_looking")}</p> : library.isError ?
      <button className="yomi-text-link" onClick={()=>void library.refetch()}>{t("detail_related_retry")}</button> :
      <div className="space-y-2 text-sm">
        {(connectionStatus !== "connected" || isMetadataSnapshot(library.data)) && <small>{t("detail_snapshot")}</small>}
        {related.map(({other,reason})=><Link className="block rounded-lg p-2 hover:bg-white/10" key={other.id} to={"/manga/"+other.id}>
          <strong dir="auto">{other.title}</strong><small className="block text-slate-400"><bdi>{reason}</bdi> · <bdi>{other.source?.name ?? t("lib_source")+" "+other.sourceId}</bdi></small>
        </Link>)}
        {!related.length && <p>{t("detail_unrelated")}</p>}
      </div>)}
  </div>;
}
