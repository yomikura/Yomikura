import { expect, it } from "vitest";
import { translations } from "../translations";
import { SyncState } from "../../api/graphql/generated/graphql";
import { syncPacks } from "./useSyncCopy";
import english from "./sync-en";

it("has a complete review, progress and device comparison in each language", async () => {
  for (const language of Object.keys(translations)) {
    const copy = language === "en" ? english : await syncPacks["./sync-"+language+".ts"]();
    expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort());
    for (const state of Object.values(SyncState)) expect(copy[state].trim()).toBeTruthy();
    for (const label of Object.values(copy)) expect(label.trim()).toBeTruthy();
    expect(copy.risk).toContain("SyncYomi");
    expect(copy.sent).toContain("KOReader");
    expect(copy.policy).toContain(copy.ask);
  }
});
