// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { verifyCoverBatch } from "./LibraryCover";

vi.mock("../../api/suwayomi/librarySession", async original => ({
  ...await original<typeof import("../../api/suwayomi/librarySession")>(),
  assertLibrarySession: vi.fn(async () => {}),
}));
const verify = vi.mocked(assertLibrarySession);
const scope = JSON.stringify(["https://library.example", "first"]);
afterEach(() => { vi.useRealTimers(); verify.mockReset(); });

it("checks a group of finished covers once and isolates other owners", async () => {
  vi.useFakeTimers();
  const jobs = Array.from({ length: 30 }, () => verifyCoverBatch(scope, 1));
  jobs.push(verifyCoverBatch(scope, 2), verifyCoverBatch(JSON.stringify(["https://library.example", "other"]), 1));
  await vi.advanceTimersByTimeAsync(16);
  await Promise.all(jobs);
  expect(verify).toHaveBeenCalledTimes(3);
  expect(verify).toHaveBeenCalledWith("https://library.example", "other");
});

it("does not reuse an in-flight check or cached success for later covers", async () => {
  vi.useFakeTimers();
  let release!: () => void;
  verify.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const first = verifyCoverBatch(scope, 1);
  await vi.advanceTimersByTimeAsync(16);
  verify.mockRejectedValueOnce(new Error("library changed"));
  const failed = Promise.allSettled([verifyCoverBatch(scope, 1), verifyCoverBatch(scope, 1)]);
  await vi.advanceTimersByTimeAsync(16);
  expect((await failed).map(result => result.status)).toEqual(["rejected", "rejected"]);
  release();
  await first;
  const next = verifyCoverBatch(scope, 1);
  await vi.advanceTimersByTimeAsync(16);
  await next;
  expect(verify).toHaveBeenCalledTimes(3);
});
