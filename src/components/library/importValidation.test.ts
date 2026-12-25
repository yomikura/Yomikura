import { expect, it } from "vitest";
import { confirmedCopies, validateImportSelection } from "./importValidation";
it.each(["cbz", "zip", "epub"])("accepts supported %s archives", (extension) => { expect(() => validateImportSelection([{ name: `Chapter.${extension}`, size: 100 }], true)).not.toThrow(); });
it("gives extraction steps when the managed server cannot read EPUB", () => {
  expect(() => validateImportSelection([{ name: "Chapter.epub", size: 100 }], false)).toThrow("Extract the images");
});
it.each(["pdf", "cbr", "rar"])("rejects the entire selection when a %s file is present", (extension) => {
  expect(() => validateImportSelection([{ name: "good.cbz", size: 20 }, { name: `bad.${extension}`, size: 20 }], true)).toThrow(`bad.${extension}`);
});
it("rejects duplicates and oversized/empty input before native work", () => {
  expect(() => validateImportSelection([{ name: "a.cbz", size: 10 }, { name: "A.CBZ", size: 10 }], true)).toThrow("unique");
  expect(() => validateImportSelection([{ name: "a.cbz", size: 0 }], true)).toThrow("nonempty");
  expect(() => validateImportSelection([{ name: "a.cbz", size: 129 * 1024 * 1024 }], true)).toThrow("128");
});

it("accepts a complete copy or the verified prefix of a stopped batch", () => {
  const names = ["01.cbz","02.cbz"];
  expect(confirmedCopies(names,{imported:names,error:null})).toBe(2);
  expect(confirmedCopies(names,{imported:[names[0]],error:"Stopped"})).toBe(1);
  expect(confirmedCopies(names,{imported:[],error:"Stopped"})).toBe(0);
  for (const imported of [[], ["01.cbz"], ["01.cbz","01.cbz"], ["02.cbz","01.cbz"], [...names,"extra"]]) {
    expect(confirmedCopies(names,{imported,error:null})).toBeUndefined();
  }
  expect(confirmedCopies(names,{imported:names,error:"Unexpected"})).toBeUndefined();
  expect(confirmedCopies(names,{imported:["02.cbz"],error:"Stopped"})).toBeUndefined();
  expect(confirmedCopies(["01.cbz"],{imported:["other.cbz"],error:null})).toBeUndefined();
});
