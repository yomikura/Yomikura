// @vitest-environment happy-dom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { acknowledgeProgress, acquireProgressLease, enqueueProgress, getProgressOperations } from "../../api/suwayomi/progressStorage";
import { DEFAULT_CHAPTER_POLICY } from "../manga/chapterPolicy";
import { loadReadingSequence } from "./readingSequence";
import { DEFAULT_SEQUENCE_CHOICES } from "./readerSequencePolicy";
import { useSettingsStore } from "../../stores/useSettingsStore";
const transport = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../../api/graphql/client", () => ({ createGraphqlClient: () => ({ GetReadingChapters: transport.read }) }));
const backend = progressBackend("http://sequence.example");
const row = (id: number) => ({ id, mangaId: 42, name: `Chapter ${id}`, chapterNumber: id, sourceOrder: id, isRead: false, isBookmarked: true, isDownloaded: false, uploadDate: "1000", scanlator: "A" });
const connection = (ids: number[], next: string | null = null, total = ids.length) => ({ chapters: { totalCount: total, pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes: ids.map(row) } });
beforeEach(() => { vi.resetAllMocks(); useSettingsStore.setState({ ...useSettingsStore.getInitialState() }); vi.stubGlobal("indexedDB", new IDBFactory()); });
afterEach(() => vi.unstubAllGlobals());
it("loads the complete paginated list before selecting eligible continuation", async () => {
  transport.read.mockResolvedValueOnce(connection([12], "after-12", 3)).mockResolvedValueOnce(connection([13, 14], null, 3));
  expect((await loadReadingSequence(backend, 42, "Fixture", 12, DEFAULT_CHAPTER_POLICY)).chapters.map((chapter) => chapter.id)).toEqual([12, 13, 14]);
  expect(transport.read.mock.calls[1][0]).toEqual({ mangaId: 42, after: "after-12" });
});
it("downloaded-only continuation cannot be bypassed by disabling filtered-chapter skipping", async () => {
  useSettingsStore.getState().updateExperience({ downloadedOnly: true });
  const data = connection([12, 13, 14]); Object.assign(data.chapters.nodes[1], { isDownloaded: true }); transport.read.mockResolvedValue(data);
  const result = await loadReadingSequence(backend, 42, "Fixture", 12, DEFAULT_CHAPTER_POLICY, undefined, { skipRead: false, skipFiltered: false, skipDuplicates: false });
  expect(result.chapters.map((chapter) => chapter.id)).toEqual([12, 13]); expect(result.chapters[1].availableOffline).toBe(true);
  expect(result.knownChapterIds).toEqual([12, 13, 14]);
  expect(result.knownChapters.map((chapter) => [chapter.id, chapter.availableOffline])).toEqual([[12, false], [13, true], [14, false]]);
});
it("uses pending local unread/read intent when building the frozen entry sequence", async () => {
  await enqueueProgress(backend, { kind: "explicit", chapter: { chapterId: 13, chapterName: "Chapter 13", chapterNumber: 13, sourceOrder: 13, mangaId: 42, mangaTitle: "Fixture", pageCount: 1 }, baseline: { isRead: false, lastPageRead: 0 }, patch: { isRead: true, lastPageRead: 0 } });
  transport.read.mockResolvedValue(connection([12, 13, 14]));
  const result = await loadReadingSequence(backend, 42, "Fixture", 12, { ...DEFAULT_CHAPTER_POLICY, filter: "unread" });
  expect(result.chapters.map((chapter) => chapter.id)).toEqual([12, 14]);
  expect(result.knownChapterIds).toEqual([12, 13, 14]);
  expect(result.knownChapters.find((chapter) => chapter.id === 13)?.isRead).toBe(true);
});
it("rejects changed totals instead of exposing a truncated list", async () => {
  transport.read.mockResolvedValueOnce(connection([12], "next", 3)).mockResolvedValueOnce(connection([13], null, 2));
  await expect(loadReadingSequence(backend, 42, "Fixture", 12, DEFAULT_CHAPTER_POLICY)).rejects.toThrow("changed");
});
it("keeps future unsaved chapters available for download-ahead despite the downloaded display filter", async () => {
  const data = connection([12, 13, 14]); Object.assign(data.chapters.nodes[0], { isDownloaded: true }); Object.assign(data.chapters.nodes[1], { isDownloaded: true });
  transport.read.mockResolvedValue(data);
  const result = await loadReadingSequence(backend, 42, "Fixture", 12, { ...DEFAULT_CHAPTER_POLICY, filter: "downloaded" });
  expect(result.chapters.map((chapter) => chapter.id)).toEqual([12, 13]);
  expect(result.downloadChapters.map((chapter) => chapter.id)).toEqual([12, 13, 14]);
});
it("rejects duplicate IDs and repeated pagination cursors", async () => {
  transport.read.mockResolvedValueOnce(connection([12], "next", 3)).mockResolvedValueOnce(connection([13], "next", 3));
  await expect(loadReadingSequence(backend, 42, "Fixture", 12, DEFAULT_CHAPTER_POLICY)).rejects.toThrow("pagination");
});

it("keeps the same season order for reader navigation, confirmed chapters, and download-ahead", async () => {
  const data = connection([12, 13, 14, 15, 16]);
  for (const [index, chapter] of data.chapters.nodes.entries()) {
    chapter.chapterNumber = [1, 2, 1, 1, 2][index];
    chapter.scanlator = index === 2 ? "B" : "A";
  }
  transport.read.mockResolvedValue(data);
  const result = await loadReadingSequence(backend, 42, "Fixture", 15, DEFAULT_CHAPTER_POLICY, undefined, { ...DEFAULT_SEQUENCE_CHOICES, skipDuplicates: true });
  expect(result.knownChapterIds).toEqual([12, 13, 14, 15, 16]);
  expect(result.chapters.map((chapter) => chapter.id)).toEqual([12, 13, 15, 16]);
  expect(result.downloadChapters.map((chapter) => chapter.id)).toEqual([12, 13, 15, 16]);
});

it.each([true,false])("retains the pending bookmark on reopen when acknowledgement is followed by a page save, value %s",async value=>{
  const chapter={chapterId:12,chapterName:"Chapter 12",chapterNumber:12,sourceOrder:12,mangaId:42,mangaTitle:"Fixture",pageCount:5};
  const baseline={isRead:false,lastPageRead:0};
  await enqueueProgress(backend,{kind:"explicit",chapter,baseline,patch:{isBookmarked:value}});
  const [operation]=await getProgressOperations(backend);
  const server=connection([12]);
  server.chapters.nodes[0].isBookmarked=!value;
  transport.read.mockImplementationOnce(async()=>{
    await acquireProgressLease(backend,"reader");
    expect(await acknowledgeProgress(operation,"reader",{...baseline,isBookmarked:value})).toBe(true);
    await enqueueProgress(backend,{kind:"reading",chapter,baseline,epoch:operation.epoch,patch:{isRead:false,lastPageRead:1}});
    return server;
  });
  const projected=await loadReadingSequence(backend,42,"Fixture",12,DEFAULT_CHAPTER_POLICY);
  expect(projected.knownChapters[0]).toMatchObject({isBookmarked:value,lastPageRead:1});
  transport.read.mockResolvedValueOnce(server);
  const fresh=await loadReadingSequence(backend,42,"Fixture",12,DEFAULT_CHAPTER_POLICY);
  expect(fresh.knownChapters[0].isBookmarked).toBe(!value);
});
