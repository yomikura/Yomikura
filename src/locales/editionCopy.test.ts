import { expect, it } from "vitest";
import english from "./editions/editions-en";
import { editionPacks } from "./editions/useEditionCopy";
import { translations } from "./translations";

it("keeps all batch and duplicate review labels and substitutions aligned", async () => {
  const variables = (text: string) => text.match(/\{\w+\}/g)?.sort() ?? [];
  for (const language of Object.keys(translations)) {
    const copy = language === "en" ? english : await editionPacks["./editions-" + language + ".ts"]();
    expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort());
    for (const key of Object.keys(english) as (keyof typeof english)[]) {
      expect(copy[key].trim()).not.toBe("");
      expect(variables(copy[key]), language + " " + key).toEqual(variables(english[key]));
    }
  }
});
