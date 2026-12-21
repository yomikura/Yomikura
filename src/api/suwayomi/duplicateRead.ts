import { DEFAULT_CHAPTER_POLICY, type PolicyChapter } from "../../features/manga/chapterPolicy";
import { readerChapterOrder } from "../../features/reader/readerSequencePolicy";
import type { SuwayomiSdk } from "../graphql/client";
import { fetchReadingChapters } from "../library/fetchReadingChapters";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { chapterIdentityMatches, type ProgressBackend } from "./backendIdentity";
import { enqueueProgress, getProgressHead, progressChanged, type ProgressOperation } from "./progressStorage";
import { isSelectedLibrary } from "./libraryUpdateState";
export function duplicateReadEnabled(backend: ProgressBackend) { return useSettingsStore.getState().experience?.duplicateReadLibraries?.[backend.key] === true; }
type ChapterReader = Pick<SuwayomiSdk, "GetReadingChapters">;
type Chapter = Awaited<ReturnType<typeof fetchReadingChapters>>[number];

// A read can affect another chapter permanently. Require the same section
// markers, including nested seasons and common abbreviated volume labels.
function editionSection(name = "") {
  return Array.from(name.matchAll(/\b(season|s|volume|vol|v)\.?\s*(\d+)\b/gi),
    ([, label, number]) => label[0].toLowerCase() + Number(number)).join("/");
}

type Edition = Pick<PolicyChapter, "id" | "name" | "chapterNumber" | "sourceOrder">;
export function matchingReadEditions<T extends Edition>(chapters: T[], origin: T) {
  if (!Number.isFinite(origin.chapterNumber) || origin.chapterNumber <= 0) return [];
  // Only use source order. GraphQL dates need not be parsed for this lookup.
  const entries = chapters.map(({ id, name, sourceOrder, chapterNumber }) => ({ id, name, sourceOrder, chapterNumber }));
  const { ordered, editionIds } = readerChapterOrder(entries, { ...DEFAULT_CHAPTER_POLICY, sort: "source" }, new Set(), true);
  const group = editionIds.get(origin.id);
  if (group === undefined) return [];
  const section = editionSection(origin.name);
  const anchor = ordered.findIndex(item => item.id === origin.id);
  const peers = new Set<T["id"]>();
  for (const step of [-1, 1]) {
    for (let i = anchor + step; i >= 0 && i < ordered.length; i += step) {
      const row = ordered[i];
      if (editionIds.get(row.id) !== group || editionSection(row.name) !== section) break;
      peers.add(row.id);
    }
  }
  return chapters.filter(item => peers.has(item.id));
}

function matches(row: Chapter, identity: ProgressOperation["chapter"]) {
  return row.id === identity.chapterId && row.name === identity.chapterName &&
    row.mangaId === identity.mangaId && row.chapterNumber === identity.chapterNumber &&
    (identity.sourceOrder === undefined || row.sourceOrder === identity.sourceOrder);
}

async function editions(sdk: ChapterReader, identity: ProgressOperation["chapter"]) {
  const nodes = await fetchReadingChapters(sdk, identity.mangaId, AbortSignal.timeout(15000));
  const original = nodes.find(item => matches(item, identity));
  if (!original) return;
  return { original, peers: matchingReadEditions(nodes, original) };
}

// An explicit reset can arrive during the list read or capability probe.
// Check both local records again just before sending the derived read.
export async function currentDuplicateOrigin(operation: ProgressOperation) {
  const { backend, duplicateOf, chapter } = operation;
  if (!duplicateOf) return;
  const [origin, target] = await Promise.all([
    getProgressHead(backend, duplicateOf.chapterId),
    getProgressHead(backend, chapter.chapterId),
  ]);
  if (!duplicateReadEnabled(backend) || !origin?.patch.isRead || !target || target.explicitUnread ||
      origin.epoch !== duplicateOf.epoch || origin.sequence < duplicateOf.sequence ||
      target.epoch !== operation.epoch || target.sequence !== operation.sequence ||
      (origin.libraryId ?? null) !== (operation.libraryId ?? null) ||
      (target.libraryId ?? null) !== (operation.libraryId ?? null) ||
      !chapterIdentityMatches(chapter, target.chapter) ||
      origin.chapter.mangaId !== chapter.mangaId || origin.chapter.mangaTitle !== chapter.mangaTitle ||
      origin.chapter.chapterNumber !== chapter.chapterNumber) return;
  return origin.chapter;
}

export async function duplicateOriginValid(operation: ProgressOperation, sdk: ChapterReader) {
  if (!operation.duplicateOf) return true;
  const origin = await currentDuplicateOrigin(operation);
  if (!origin) return false;
  // A failed lookup must retry. A confirmed mismatch cancels only the
  // derived read, even if the same operation also carries a bookmark.
  const current = await editions(sdk, origin);
  if (!current || (!operation.backend.isDemo && !current.original.isRead) ||
      !current.peers.some(item => matches(item, operation.chapter))) return false;
  const latest = await currentDuplicateOrigin(operation);
  return !!latest && chapterIdentityMatches(origin, latest);
}

/** Queue peers before acknowledging the original, so an interrupted lookup retries durably. */
export async function queueDuplicateReads(backend: ProgressBackend, operation: ProgressOperation, sdk: ChapterReader) {
  if (operation.duplicateOf || !duplicateReadEnabled(backend) || !operation.patch.isRead ||
      !Number.isFinite(operation.chapter.chapterNumber) || operation.chapter.chapterNumber <= 0 ||
      !isSelectedLibrary(backend)) return;
  const current = await editions(sdk, operation.chapter);
  if (!current) throw new Error("Duplicate editions couldn’t be identified. Their read state is retained for review.");
  for (const item of current.peers) {
    if (!isSelectedLibrary(backend) || !duplicateReadEnabled(backend)) return;
    if (item.isRead) continue;
    const chapter = { chapterId: item.id, chapterName: item.name, chapterNumber: item.chapterNumber, mangaId: item.mangaId, mangaTitle: operation.chapter.mangaTitle, pageCount: item.pageCount, sourceOrder: item.sourceOrder };
    const head = await getProgressHead(backend, item.id);
    if (head && (head.sequence > head.acknowledgedSequence || head.patch.isRead ||
        !chapterIdentityMatches(head.chapter, chapter) || (head.explicitUnread ??
          (head.lastKind === "explicit" && head.dirtyFields?.includes("isRead"))))) continue;
    const result = await enqueueProgress(backend, { kind: "reading", libraryId: operation.libraryId, chapter, patch: { isRead: true }, baseline: { isRead: item.isRead, lastPageRead: item.lastPageRead }, epoch: head?.epoch ?? 0, expectedSequence: head?.sequence ?? 0,
      duplicateOf: { chapterId: operation.chapter.chapterId, epoch: operation.epoch, sequence: operation.sequence } });
    if (result.accepted) progressChanged(backend, "queued");
  }
}
