import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { chapterPolicyKey, mangaReaderSettingsKey } from "../../stores/mangaReaderSettings";
import { parseChapterTimestamp } from "./chapterDate";

export type ChapterFilter = "all" | "unread" | "bookmarked" | "downloaded";
export interface ChapterPolicy { sort: "number" | "source" | "date"; descending: boolean; filter: ChapterFilter; scanlator: string; preferred?: string[] }
export const DEFAULT_CHAPTER_POLICY: ChapterPolicy = { sort: "number", descending: false, filter: "all", scanlator: "all" };
export interface PolicyChapter { id: string | number; chapterNumber: number; sourceOrder?: number; uploadDate?: string | number; name?: string; isRead?: boolean; isBookmarked?: boolean; isDownloaded?: boolean; scanlator?: string | null; lastPageRead?: number; pageCount?: number; hasPosition?: boolean }

/** Parse once per search, before filtering editions or paging the results. */
export function chapterSearch(query: string) {
  const text = query.trim().toLowerCase();
  const exact = /^#\s*(\d+(?:[.,]\d+)?)$/.exec(text);
  const range = /^#?(\d+(?:[.,]\d+)?)\s*[-–]\s*#?(\d+(?:[.,]\d+)?)$/.exec(text);
  const numeric = exact ?? range;
  if (numeric) {
    const from = Number(numeric[1].replace(",", "."));
    const to = range ? Number(range[2].replace(",", ".")) : from;
    const low = Math.min(from, to), high = Math.max(from, to);
    return (chapter: Pick<PolicyChapter, "name"|"chapterNumber"|"scanlator">) => chapter.chapterNumber >= low && chapter.chapterNumber <= high;
  }
  return (chapter: Pick<PolicyChapter, "name"|"chapterNumber"|"scanlator">) => !text ||
    `${chapter.name ?? ""} ${chapter.chapterNumber} ${chapter.scanlator ?? ""}`.toLowerCase().includes(text);
}

export function chapterSection(name?: string) {
  const section = name?.match(/\b(season|volume|vol\.?)\s*(\d+)\b/i);
  return section ? `${section[1].toLowerCase() === "season" ? "season" : "volume"}:${Number(section[2])}` : undefined;
}

/** Count only whole-number gaps within a known sequence. Specials cannot establish a gap. */
export function countPossibleMissingChapters(chapters: ReadonlyArray<Pick<PolicyChapter, "name" | "chapterNumber" | "sourceOrder">>) {
  const order = chapters.map((chapter) => chapter.sourceOrder);
  if (order.some((value) => !Number.isSafeInteger(value)) || new Set(order).size !== order.length) return 0;
  const sorted = [...chapters].sort((a, b) => a.sourceOrder! - b.sourceOrder!);
  let count = 0, uncertain = false;
  let previous: number | undefined, section: string | undefined;
  // Only count unseen numbers inside a supported jump. Merge overlapping
  // jumps without expanding large gaps or bridging across specials.
  const reach = new Map<number,number>();
  const missing = () => {
    if (uncertain) return 0;
    let result = 0, end = -1, last = -1;
    for (const n of [...reach.keys()].sort((a,b)=>a-b)) {
      if (n <= end) result += n-last-1;
      end = Math.max(end, reach.get(n)!);
      last = n;
    }
    return result;
  };
  for (const chapter of sorted) {
    const nextSection = chapterSection(chapter.name);
    if (section && nextSection && section !== nextSection) {
      count += missing();
      reach.clear();
      uncertain = false;
      previous = undefined;
    }
    section = nextSection ?? section;
    const number = Math.floor(chapter.chapterNumber);
    if (!Number.isSafeInteger(number) || number < 0 || /^(?:special|extra|bonus|omake|interlude|prologue|epilogue)\b/i.test(chapter.name?.trim() ?? "")) {
      previous = undefined;
      continue;
    }
    if (previous !== undefined) {
      if (number < previous && number > 1 && !reach.has(number)) uncertain = true;
      if (number > previous + 1) reach.set(previous, Math.max(number, reach.get(previous)!));
    }
    if (!reach.has(number)) reach.set(number, number);
    previous = number;
  }
  return count + missing();
}
export function normalizeChapterPolicy(value?: Partial<ChapterPolicy>): ChapterPolicy {
  const preferred = Array.isArray(value?.preferred)
    ? [...new Set(value.preferred.filter(name => typeof name === "string" && name.trim()))] : [];
  return { ...(preferred.length ? { preferred } : {}), sort: value?.sort === "source" || value?.sort === "date" ? value.sort : "number", descending: value?.descending === true,
    filter: value?.filter === "unread" || value?.filter === "bookmarked" || value?.filter === "downloaded" ? value.filter : "all", scanlator: typeof value?.scanlator === "string" ? value.scanlator : "all" };
}
/** Newest-first is a display preference; reading still proceeds forwards. */
export function readingPolicy(policy: ChapterPolicy): ChapterPolicy {
  return { ...policy, descending: false };
}

export function resumeChapter<T extends PolicyChapter>(chapters: T[], policy: ChapterPolicy, cachedIds: ReadonlySet<number>): T | undefined {
  return selectChapters(chapters, readingPolicy(policy), cachedIds).find((chapter) => chapter.isRead === false);
}
export function selectChapters<T extends PolicyChapter>(chapters: T[], policy: ChapterPolicy, cachedIds: ReadonlySet<number>, anchorId?: number): T[] {
  const value = (chapter: T) => policy.sort === "source" ? chapter.sourceOrder : policy.sort === "date" ? parseChapterTimestamp(chapter.uploadDate ?? "") ?? undefined : Number.isFinite(chapter.chapterNumber) && chapter.chapterNumber >= 0 ? chapter.chapterNumber : undefined;
  return chapters.filter((chapter) => Number(chapter.id) === anchorId || ((policy.scanlator === "all" || chapter.scanlator === policy.scanlator)
    && (policy.filter === "all" || policy.filter === "unread" && chapter.isRead === false || policy.filter === "bookmarked" && chapter.isBookmarked === true || policy.filter === "downloaded" && (chapter.isDownloaded || cachedIds.has(Number(chapter.id))))))
    .sort((a, b) => {
      const av = value(a), bv = value(b); const direction = policy.descending ? -1 : 1;
      if (av === undefined || bv === undefined) { if (av !== bv) return av === undefined ? 1 : -1; }
      else if (av !== bv) return (av - bv) * direction;
      return ((a.sourceOrder ?? 0) - (b.sourceOrder ?? 0)) * direction || Number(a.id) - Number(b.id);
    });
}

export function bookPolicy(policies: Record<string, ChapterPolicy>, backend: ProgressBackend | undefined, id: number | string) {
  if (!backend) return normalizeChapterPolicy();
  const scoped = backend.libraryId || backend.isDemo ? policies[chapterPolicyKey(backend, id)] : undefined;
  // Retain legacy display choices. Never import a ranked list across library identities.
  const legacy = policies[mangaReaderSettingsKey(backend, id)];
  return normalizeChapterPolicy(scoped ?? (legacy && { ...legacy, preferred: undefined }));
}
