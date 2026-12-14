import { expect, test } from "vitest";
import type { CachedChapter } from "../../api/suwayomi/offlineCache";
import { matchingCopies } from "./ReadingAvailability";

const backend = { isDemo: false, key: "a", libraryId: "first", serverBaseUrl: "https://library.example" };
const book = { backend, mangaId: 9, title: "Dusk" };
const copy: CachedChapter = {
  serverBaseUrl: backend.serverBaseUrl, libraryId: backend.libraryId,
  mangaId: book.mangaId, mangaTitle: book.title, pageCount: 2, pages: ["a", "b"], cachedUrls: ["a", "b"],
  id: 8, name: "Chapter 1", chapterNumber: 1, sourceOrder: 1, cacheKey: "k", cachedAt: 123, totalSizeBytes: 9,
};

test("reading availability rejects foreign, unowned, partial and inconsistent records", () => {
  const copies = [
    copy, { ...copy, isDemo: true }, { ...copy, serverBaseUrl: "https://other.example" },
    { ...copy, libraryId: "second" }, { ...copy, mangaTitle: "Dawn" }, { ...copy, mangaId: 2 },
    { ...copy, cachedUrls: ["a"] }, { ...copy, cachedUrls: ["a", ""] }, { ...copy, pageCount: 0, cachedUrls: [] },
  ];
  expect(matchingCopies({ ...book, copies })).toEqual([copy]);
  expect(matchingCopies({ ...book, backend: { ...backend, libraryId: undefined },
    copies: [{ ...copy, libraryId: undefined }] })).toEqual([]);
});

test("earlier demo downloads stay in the demo library", () => {
  const title = "[Demo] Dusk";
  const demo = { ...copy, mangaTitle: title, libraryId: undefined };
  expect(matchingCopies({ ...book, title, backend: { ...backend, isDemo:true, libraryId: undefined },
    copies:[demo, { ...demo, isDemo:false }] })).toEqual([demo]);
});
