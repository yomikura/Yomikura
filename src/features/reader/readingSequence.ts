import { createGraphqlClient } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { getCachedChaptersForManga } from "../../api/suwayomi/offlineCache";
import { getProgressHeads, getProgressOperations, type ProgressOperation } from "../../api/suwayomi/progressStorage";
import type { ChapterPolicy, PolicyChapter } from "../manga/chapterPolicy";
import { DEFAULT_SEQUENCE_CHOICES, readerChapterOrder, selectReaderSequence, type ReaderSequenceChoices } from "./readerSequencePolicy";
import { fetchReadingChapters } from "../../api/library/fetchReadingChapters";
import { useSettingsStore } from "../../stores/useSettingsStore";

export async function loadReadingSequence(backend: ProgressBackend, mangaId: number, title: string, anchorId: number, policy: ChapterPolicy, signal?: AbortSignal, choices: ReaderSequenceChoices = DEFAULT_SEQUENCE_CHOICES) {
  if (useSettingsStore.getState().experience?.downloadedOnly) { policy = { ...policy, filter: "downloaded" }; choices = { ...choices, skipFiltered: true }; }
  const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { signal, libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
  let chapters: (PolicyChapter & { mangaId: number })[] = [];
  let offline = false;
  // Capture only pending bookmark edits, before requesting the list. An
  // acknowledgement during that request must not revive the older server value.
  const pending=new Map<number,ProgressOperation>();
  if(!backend.isDemo) {
    for(const edit of await getProgressOperations(backend)){
      if((edit.libraryId??null)===(backend.libraryId??null) && edit.chapter.mangaId===mangaId &&
        edit.chapter.mangaTitle===title && edit.patch.isBookmarked!==undefined)
        pending.set(edit.chapter.chapterId,edit);
    }
    signal?.throwIfAborted();
  }
  try {
    chapters = (await fetchReadingChapters(sdk, mangaId, signal)).map((chapter) => ({ ...chapter, uploadDate: String(chapter.uploadDate ?? "") }));
  } catch (error) {
    if (signal?.aborted) throw error;
    const cached = await getCachedChaptersForManga(backend.serverBaseUrl, mangaId, backend.isDemo, backend.libraryId ?? "");
    if (!cached.length) throw error;
    chapters = cached.filter((chapter) => chapter.mangaTitle === title).map((chapter) => ({ ...chapter, isRead: chapter.isRead ?? false, isDownloaded: false })); offline = true;
  }
  if (signal?.aborted) throw new DOMException("Reader closed", "AbortError");
  if (!chapters.some((chapter) => Number(chapter.id) === anchorId)) throw new Error("The opening chapter is absent from the confirmed list. Reopen the reader.");
  const heads = await getProgressHeads(backend); const cached = await getCachedChaptersForManga(backend.serverBaseUrl, mangaId, backend.isDemo, backend.libraryId ?? "");
  const byId=new Map(heads.map(head=>[head.chapter.chapterId,head]));
  const desired = chapters.map((chapter) => {
    const head = byId.get(Number(chapter.id));
    if(!head || head.chapter.mangaId!==mangaId || head.chapter.mangaTitle!==title ||
      head.chapter.chapterName!==chapter.name || head.chapter.chapterNumber!==chapter.chapterNumber)return chapter;
    const edit=pending.get(head.chapter.chapterId);
    const captured=edit && edit.chapter.chapterName===chapter.name && edit.chapter.chapterNumber===chapter.chapterNumber &&
      (edit.chapter.sourceOrder===undefined || edit.chapter.sourceOrder===chapter.sourceOrder) &&
      edit.chapter.localPath===head.chapter.localPath && edit.sequence<=head.sequence ? edit.patch.isBookmarked : undefined;
    const bookmark=head.patch.isBookmarked??captured;
    if(!offline && !backend.isDemo && head.sequence<=head.acknowledgedSequence)
      return captured===undefined ? chapter : {...chapter,isBookmarked:bookmark};
    return { ...chapter,
      ...(backend.isDemo || head.dirtyFields?.includes("isRead") ? { isRead: head.patch.isRead } : {}), ...(backend.isDemo || head.dirtyFields?.includes("lastPageRead") ? { lastPageRead: head.patch.lastPageRead } : {}),
      ...(bookmark !== undefined ? { isBookmarked: bookmark } : {}) };
  });
  const cachedIds = new Set(cached.map((chapter) => chapter.id));
  // Retain the complete confirmed forward order separately from eligible
  // continuation. Download/unread/scanlator filters must not imply "no next".
  const order = readerChapterOrder(desired, policy, cachedIds, choices.skipDuplicates);
  const knownChapters = order.ordered.map((chapter) => {
    const id = Number(chapter.id), savedOnDevice = cachedIds.has(id);
    return { ...chapter, id, savedOnDevice, availableOffline: chapter.isDownloaded || savedOnDevice };
  });
  const knownChapterIds = knownChapters.map((chapter) => chapter.id);
  return { chapters: selectReaderSequence(desired, policy, cachedIds, anchorId, choices, order).map((chapter) => ({ ...chapter, id: Number(chapter.id), availableOffline: chapter.isDownloaded || cachedIds.has(Number(chapter.id)) })),
    downloadChapters: selectReaderSequence(desired, { ...policy, filter: "all" }, cachedIds, anchorId, { ...choices, skipRead: false }, order).map((chapter) => ({ ...chapter, id: Number(chapter.id) })), knownChapters, knownChapterIds, offline };
}
