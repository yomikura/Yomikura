import { useTranslation } from "../../hooks/useTranslation";
import { lazy, Suspense } from "react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { bookNoteScope } from "./bookNoteStorage";

const NotesEditor = lazy(() => import("./NotesEditor"));

export function BookNotes({ backend, mangaId, title }: { backend: ProgressBackend; mangaId: number; title: string }) {
  const { t } = useTranslation();
  return <Suspense fallback={<p role="status">{t("detail_notes")}…</p>}>
    <NotesEditor key={bookNoteScope(backend, mangaId, title)} backend={backend} mangaId={mangaId} title={title} />
  </Suspense>;
}
