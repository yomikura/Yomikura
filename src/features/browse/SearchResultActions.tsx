import { named, useDiscoverCopy } from "../../locales/discover/DiscoverCopy";
import { LibraryEntryDialog } from "../../components/library/LibraryEntryDialog";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { FetchSourceMangaMutation } from "../../api/graphql/generated/graphql";
import "./discover.css";
import { BookLink } from "../../app/BookNavigation";
import { LibraryCover } from "../../components/library/LibraryCover";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Plus, Settings } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";


type Book = { id: string | number; title: string; inLibrary?: boolean | null };
export function updateSearchMembership<T extends Book>(books: T[], added: number, removed?: number) {
  return books.map((book) => {
    const id = Number(book.id);
    return id === added || id === removed ? { ...book, inLibrary: id === added } : book;
  });
}

function SearchLibraryAction({ book, onSaved }: { book: Book; onSaved: (added: number, removed?: number) => void }) {
  const copy = useDiscoverCopy();
  const [open, setOpen] = useState(false);
  const connected = useSettingsStore((state) => state.mockMode || state.connectionStatus === "connected");
  if (book.inLibrary) return <span className="catalog-saved">{copy.already}</span>;
  return <>
    <button type="button" className="catalog-add" disabled={!connected}
      aria-label={named(copy.addBook, book.title)} onClick={() => setOpen(true)}><Plus aria-hidden="true" /></button>
    {open && createPortal(<LibraryEntryDialog mangaId={Number(book.id)} mangaTitle={book.title} onSaved={onSaved} onClose={() => setOpen(false)} />, document.body)}
  </>;
}

export function SearchSourcePreferences({ source }: { source: { id: unknown; name: string } }) {
  const copy = useDiscoverCopy();
  return <Link to={`/browse/source/${encodeURIComponent(String(source.id))}/settings`} state={{ fromSourceResults: true }}
    aria-label={named(copy.preferences, source.name)} className="yomi-button yomi-button-quiet"><Settings aria-hidden="true" />{copy.prefs}</Link>;
}

export function MangaCard({ manga, serverBaseUrl, onSaved }: {
  manga: Book & { thumbnailUrl?: string | null };
  serverBaseUrl: string;
  onSaved: (added: number, removed?: number) => void;
}) {
  const cover = manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl) : undefined;
  return <div className="catalog-book">
    <BookLink bookId={manga.id} aria-label={manga.title}>
      <LibraryCover cache={false} src={cover} alt="" loading="lazy" />
      <span dir="auto">{manga.title}</span>
    </BookLink>
    <SearchLibraryAction book={manga} onSaved={onSaved} />
  </div>;
}

export function catalogMembership(client: QueryClient, catalogKey: QueryKey) {
  return (added: number, removed?: number) => {
    void client.invalidateQueries({ queryKey: ["global-search-batch"] });
    void client.invalidateQueries({ queryKey: ["source-browse"], refetchType: "none" });
    client.setQueryData<FetchSourceMangaMutation>(catalogKey, (current) => current?.fetchSourceManga ? {
      fetchSourceManga: { ...current.fetchSourceManga, mangas: updateSearchMembership(current.fetchSourceManga.mangas, added, removed) },
    } : current);
  };
}
