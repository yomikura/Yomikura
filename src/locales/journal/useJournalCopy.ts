import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./journal-en";

export const journalPacks = import.meta.glob<typeof english>(
  ["./journal-*.ts", "!./journal-en.ts"], { import: "default" },
);

export function useJournalCopy() {
  const { language } = useTranslation();
  const load = journalPacks["./journal-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["journal-copy", language],
    queryFn: () => load(),
    enabled: !!load,
    staleTime: Infinity,
    retry: false,
  });
  const copy = data ?? english;
  function message(key: keyof typeof english, values: Record<string, string | number>) {
    return copy[key].replace(/\{(\w+)\}/g, (token, name) => {
      const value = values[name];
      return typeof value === "number" ? value.toLocaleString(language) : value ?? token;
    });
  }
  return { copy, message, language };
}
