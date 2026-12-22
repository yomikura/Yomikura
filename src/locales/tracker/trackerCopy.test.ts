import { expect, it } from "vitest";
import { translations } from "../translations";
import { trackerPacks } from "./useTrackerCopy";
import english from "./tracker-en";

it("offers distinct tracker actions and complete labels in every language", async () => {
  for (const language of Object.keys(translations)) {
    const copy = language === "en" ? english : await trackerPacks["./tracker-"+language+".ts"]();
    expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort());
    for (const value of Object.values(copy)) expect(value.trim()).toBeTruthy();
    for (const key of ["signOutTitle","signOutNamed","region","connect","browser"] as const)
      expect(copy[key].match(/\{name\}/g)).toHaveLength(1);
    expect(copy.link).not.toEqual(copy.unlink);
    expect(copy.search).not.toEqual(copy.bind);
    expect(copy.save).not.toEqual(copy.cancelEdit);
  }
});
