import { expect, it } from "vitest";
import { translations } from "../translations";
import { importPacks } from "./useImportCopy";
import english from "./imports-en";

it("has complete local import guidance with matching counts in every language", async () => {
  for (const language of Object.keys(translations)) {
    const copy = language === "en" ? english : await importPacks["./imports-" + language + ".ts"]();
    expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort());
    for (const key of Object.keys(english) as (keyof typeof english)[]) {
      expect(copy[key].trim()).not.toBe("");
      expect(copy[key].match(/\{count\}/g)).toEqual(english[key].match(/\{count\}/g));
    }
    expect(copy.limit).toMatch(/128.*256/);
    expect(copy.success).not.toBe(copy.partial);
  }
});
