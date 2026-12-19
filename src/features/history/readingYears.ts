import type { HistoryItem } from "./historyModel";

// History records one latest visit per chapter. Never count a missed sync as
// another visit, derive durations, or invent sessions from completion state.
export function readingYears(chapters: readonly HistoryItem[], now = Date.now()) {
  const years = new Map<number, HistoryItem[]>();
  for (const chapter of chapters) {
    if (!(chapter.readAt > 0 && chapter.readAt <= now)) continue;
    const year = new Date(chapter.readAt).getFullYear();
    if (!Number.isFinite(year)) continue;
    let bucket = years.get(year);
    if (!bucket) years.set(year, bucket = []);
    bucket.push(chapter);
  }
  return years;
}

export function readingSummary(chapters: readonly HistoryItem[], month?: number) {
  const months = Array<number>(12).fill(0);
  const books = new Map<number, { id: number; title: string; count: number }>();
  const days = new Set<number>();
  let count = 0;
  for (const chapter of chapters) {
    const date = new Date(chapter.readAt);
    const index = date.getMonth();
    months[index]++;
    if (month !== undefined && month !== index) continue;
    days.add(index * 32 + date.getDate());
    count++;
    const book = books.get(chapter.mangaId);
    if (book) book.count++;
    else books.set(chapter.mangaId, { id: chapter.mangaId, title: chapter.manga.title, count: 1 });
  }
  const top = [...books.values()].sort((a,b) => b.count - a.count || a.id - b.id).slice(0,3);
  return {months, top, count, titles: books.size, days: days.size};
}
