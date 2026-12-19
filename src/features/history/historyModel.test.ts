import { describe, expect, it } from "vitest";
import { readingSummary, readingYears } from "./readingYears";
import { mergeReadingHistory, type HistoryItem, type ServerHistoryChapter } from "./historyModel";
import type { ReadingHistoryEvent } from "../../api/suwayomi/offlineCache";
const now = 1_790_000_000_000;
const server = (id: number, mangaId = 1, readAt = now + id): ServerHistoryChapter => ({ id, mangaId, name: `Chapter ${id}`, chapterNumber: id, lastPageRead: 3, pageCount: 10, isRead: false, lastReadAt: String(readAt), manga: { id: mangaId, title: `Comic ${mangaId}` } });
const local = (id: number, patch: Partial<ReadingHistoryEvent> = {}): ReadingHistoryEvent => ({ historyKey: `server::${id}`, serverBaseUrl: "http://server", chapterId: id, chapterName: `Chapter ${id}`, chapterNumber: id, mangaId: 1, mangaTitle: "Comic 1", lastPageRead: 5, pageCount: 10, isRead: false, readAt: now + 100, ...patch });

describe("comic-level reading history", () => {
  it("prefers actual demo progress over a newer sample timestamp", () => {
    const title = "[Demo] Moonlit Courier";
    const sample = { ...server(1), manga: { id: 1, title }, lastPageRead: 0 };
    const saved = local(1, { mangaTitle: title, isDemo: true, readAt: now - 86400000 });
    expect(mergeReadingHistory([sample], [saved], true)[0]).toMatchObject({ isLocal: true, lastPageRead: 5 });
  });
  it("shows one latest chapter per comic across overlapping backend pages", () => {
    const result = mergeReadingHistory([server(1), server(2), server(3, 2), server(2)], [], false);
    expect(result.map((item) => item.id)).toEqual(["3", "2"]);
  });
  it("uses the last-read time rather than the highest chapter number when rereading", () => {
    expect(mergeReadingHistory([server(50), server(2, 1, now + 200)], [], false)[0].id).toBe("2");
  });
  it("merges offline activity before choosing the comic's latest chapter", () => {
    const result = mergeReadingHistory([server(1), server(2)], [local(1)], false);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "1", lastPageRead: 5, isLocal: true });
  });
  it("keeps the matching server cover when newer local progress wins", () => {
    const known = server(1);
    known.manga.thumbnailUrl = "/covers/comic-1";
    const [result] = mergeReadingHistory([known], [local(1)], false);
    expect(result).toMatchObject({ lastPageRead: 5, isLocal: true, manga: { thumbnailUrl: "/covers/comic-1" } });
  });
  it("hides earlier chapters of a removed comic, including pages loaded afterward", () => {
    const marker = local(2, { isHidden: true, hideMangaBefore: now + 200, readAt: now + 200 });
    expect(mergeReadingHistory([server(1), server(2)], [marker], false)).toEqual([]);
    expect(mergeReadingHistory([server(1), server(2)], [marker, local(3, { readAt: now + 201 })], false)[0].id).toBe("3");
  });
  it("a fresh local read can reappear even when the server clock was ahead at removal", () => {
    const marker = local(2, { isHidden: true, hideMangaBefore: now + 60_000, readAt: now + 200 });
    expect(mergeReadingHistory([server(2, 1, now + 60_000)], [marker, local(2, { readAt: now + 201 })], false)[0].id).toBe("2");
  });
  it("keeps demo removals separate from the live comic with the same numeric ID", () => {
    const marker = local(1, { isDemo: true, isHidden: true, hideMangaBefore: now + 500 });
    expect(mergeReadingHistory([server(1)], [marker], false)).toHaveLength(1);
  });
  it("does not let old local identity replace a reused chapter ID", () => {
    expect(mergeReadingHistory([server(1)], [local(1, { mangaId: 99, mangaTitle: "Old book" })], false)[0].manga.title).toBe("Comic 1");
  });
  it("ignores chapters that have no reading activity", () => {
    expect(mergeReadingHistory([server(1, 1, 0)], [], false)).toEqual([]);
  });
});

describe("year in review", () => {
  const visibleChapters = (server: ServerHistoryChapter[], local: ReadingHistoryEvent[], demo: boolean) => {
    const result: HistoryItem[] = [];
    mergeReadingHistory(server, local, demo, chapter => result.push(chapter));
    return result;
  };
  const start = new Date(2024, 0, 1).getTime();
  const leap = new Date(2024, 1, 29, 13).getTime();
  const end = new Date(2025, 0, 1).getTime();
  it("keeps one latest visit per chapter across local dates without counting future activity", () => {
    const chapters=visibleChapters([
      server(1,1,start-1),server(2,1,start),server(3,1,leap),server(4,2,leap),
      server(5,1,end+10),server(6,1,start-10),
    ],[local(1,{readAt:start+1000})],false);
    const years=readingYears(chapters,end);
    expect([...years.keys()].sort()).toEqual([2023,2024]);
    const all=readingSummary(years.get(2024)!);
    expect(all).toMatchObject({titles:2,count:4,days:2});
    expect(all.months.slice(0,3)).toEqual([2,2,0]);
    expect(all.top.map(({count})=>count)).toEqual([3,1]);
    const jan=readingSummary(years.get(2024)!,0);
    expect(jan).toMatchObject({titles:1,count:2,days:1,months:all.months});
  });
  it("does not recover hidden chapters, removed titles or demo entries",()=>{
    const chapters=visibleChapters([server(1),server(2),server(3,2)],[
      local(1,{isHidden:true}),local(2,{hideMangaBefore:now+100,isHidden:true,readAt:now+100}),
      local(4,{isDemo:true}),
    ],false);
    expect(chapters.map(chapter=>chapter.id)).toEqual(["3"]);
  });
});
