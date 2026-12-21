import { expect, it } from "vitest";
import english from "./profiles/profiles-en";
import { profilesPacks } from "./profiles/useProfileCopy";
import { translations } from "./translations";

it("keeps all profiles labels and substitutions aligned", async () => {
  const variables = (text: string) => text.match(/\{\w+\}/g)?.sort() ?? [];
  for (const language of Object.keys(translations)) {
    const copy = language === "en" ? english : await profilesPacks["./profiles-" + language + ".ts"]();
    expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort());
    for (const key of Object.keys(english) as (keyof typeof english)[]) {
      expect(copy[key].trim()).not.toBe("");
      expect(variables(copy[key]), language + " " + key).toEqual(variables(english[key]));
    }
  }
});
