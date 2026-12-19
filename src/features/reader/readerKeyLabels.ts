import type { ReaderKeyAction } from "./readerKeyboard";

export const readerActionLabels = {
  nextPage: "reader_next_page", prevPage: "reader_previous_page", toggleOverlay: "keys_exit",
  cycleFit: "keys_fit", cycleSpread: "keys_spread", firstPage: "keys_first", lastPage: "keys_last",
  previousChapter: "reader_previous_chapter", nextChapter: "keys_next",
  autoplay: "keys_auto", slower: "keys_slower", faster: "keys_faster", toggleControls: "reader_toggle_controls",
} as const satisfies Record<ReaderKeyAction, string>;

const keyNames = { " ": "keys_space", arrowleft: "keys_left", arrowright: "keys_right", arrowup: "keys_up", arrowdown: "keys_down" } as const;
export function readerKeyName(key: string, t: (key: typeof keyNames[keyof typeof keyNames]) => string) {
  return Object.prototype.hasOwnProperty.call(keyNames, key) ? t(keyNames[key as keyof typeof keyNames]) : key === "escape" ? "Esc" : key.toUpperCase();
}
