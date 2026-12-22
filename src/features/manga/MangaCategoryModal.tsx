import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { currentAuthRevision } from "../../api/suwayomi/desktopAuth";
import { useCollectionCopy } from "../../locales/collections/useCollectionCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { assertLibraryEntryBackend, libraryInventoryKey } from "../../components/library/libraryEntry";
import { BookDetailDialog } from "./BookDetailDialog";

interface MangaCategoryModalProps {
  backend: ProgressBackend;
  onClose: () => void;
  mangaId: number;
  title: string;
  sourceId: unknown;
  currentCategoryIds: number[];
  allowRemoval: boolean;
}

export default function MangaCategoryModal({ backend, onClose, mangaId, title, sourceId, currentCategoryIds, allowRemoval }: MangaCategoryModalProps) {
  const queryClient = useQueryClient();
  const { copy } = useCollectionCopy();
  const { t } = useTranslation();
  // Derive the edit from the original view, even if Details refetches while open.
  const [original] = useState(() => ({
    ids: currentCategoryIds, title, sourceId: String(sourceId),
    profile: useSettingsStore.getState().activeProfileId, auth: currentAuthRevision(),
  }));
  const [selectedIds, setSelectedIds] = useState(original.ids);
  const added = selectedIds.filter(id => !original.ids.includes(id));
  const removed = original.ids.filter(id => !selectedIds.includes(id));
  const sdk = useMemo(() => createGraphqlClient(backend.serverBaseUrl + "/api/graphql",
    { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);

  const categories = useQuery({
    queryKey: ["categories", backend.serverBaseUrl, backend.isDemo, backend.libraryId],
    queryFn: ({ signal }) => sdk.GetCategories(undefined, undefined, signal),
  });
  const save = useMutation({
    mutationFn: async (remove: boolean) => {
      const signal = AbortSignal.timeout(15000);
      const checkOwner = () => {
        assertLibraryEntryBackend(backend);
        if (original.profile !== useSettingsStore.getState().activeProfileId || original.auth !== currentAuthRevision())
          throw new Error("Session changed");
      };
      const readBook = async () => {
        checkOwner();
        const { manga } = await sdk.GetMigrationManga({ id: mangaId }, undefined, signal);
        checkOwner();
        if (manga.id !== mangaId || manga.title !== original.title || String(manga.sourceId) !== original.sourceId)
          throw new Error("Book changed");
        return manga;
      };
      const current = await readBook();
      if (remove) {
        if (!current.inLibrary) return;
        checkOwner();
        await sdk.ToggleMangaLibrary({ input: { id: mangaId, patch: { inLibrary: false } } }, undefined, signal);
        if ((await readBook()).inLibrary) throw new Error("Removal unconfirmed");
        return;
      }
      if (!current.inLibrary) throw new Error("Membership changed");
      const ids = new Set(current.categories.nodes.map(item => item.id));
      const addToCategories = added.filter(id => !ids.has(id));
      const removeFromCategories = removed.filter(id => ids.has(id));
      if (!addToCategories.length && !removeFromCategories.length) return;
      checkOwner();
      await sdk.UpdateMangaCategories({ input: { id: mangaId, patch: { addToCategories, removeFromCategories } } }, undefined, signal);
      const result = await readBook();
      const actual = new Set(result.categories.nodes.map(item => item.id));
      if (!result.inLibrary || added.some(id => !actual.has(id)) || removed.some(id => actual.has(id)))
        throw new Error("Collection changes unconfirmed");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["manga", String(mangaId), backend.serverBaseUrl, backend.isDemo] });
      void queryClient.invalidateQueries({ queryKey: ["library"] });
      void queryClient.invalidateQueries({queryKey:["updates"]});
      void queryClient.invalidateQueries({ queryKey: libraryInventoryKey(backend) });
      onClose();
    },
  });
  const changed = added.length > 0 || removed.length > 0;
  const entries = categories.data?.categories.nodes ?? [];

  return <BookDetailDialog title={t("detail_edit")} subtitle={title} variant="compact" onClose={onClose} busy={save.isPending}>
    <form onSubmit={(event) => { event.preventDefault(); if (changed && categories.isSuccess && !save.isPending) save.mutate(false); }}>
      {categories.isPending && <p className="text-sm text-slate-400" role="status">{copy.editLoading}</p>}
      {categories.isError && <p className="text-sm" role="alert">{copy.editLoadFailed} <button type="button"
        className="yomi-text-link" onClick={() => void categories.refetch()}>{t("retry")}</button></p>}
      {categories.isSuccess && !entries.length && <p className="text-sm text-slate-400">{copy.editEmpty}</p>}
      <fieldset className="yomi-book-category-list" disabled={save.isPending}>
        <legend className="sr-only">{copy.editGroup}</legend>
        {entries.map(({ id, name }) => {
          const categoryId = Number(id);
          return <label key={id}>
            <span>{name}</span>
            <input type="checkbox" checked={selectedIds.includes(categoryId)} onChange={(event) => {
              const checked = event.target.checked;
              setSelectedIds((current) => checked ? [...current, categoryId] : current.filter((item) => item !== categoryId));
            }} />
          </label>;
        })}
      </fieldset>
      {save.isError && <p role="alert" className="mt-3 text-sm">{copy.editFailed}</p>}
      <div className="yomi-book-dialog-footer">
        {allowRemoval && <button type="button" className="yomi-button yomi-button-secondary yomi-book-remove" disabled={save.isPending}
          onClick={() => save.mutate(true)}>{copy.editRemove}</button>}
        <button type="button" className="yomi-button yomi-button-secondary" disabled={save.isPending} onClick={onClose}>{t("cancel")}</button>
        <button type="submit" className="yomi-button yomi-button-primary" disabled={!changed || !categories.isSuccess} aria-disabled={save.isPending}>
          {save.isPending && !save.variables ? copy.editSaving : copy.editSave}
        </button>
      </div>
    </form>
  </BookDetailDialog>;
}
