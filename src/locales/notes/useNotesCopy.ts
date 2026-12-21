import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./notes-en";

export const notesPacks = import.meta.glob<typeof english>(
  ["./notes-*.ts", "!./notes-en.ts"], { import: "default" },
);

export function useNotesCopy() {
  const { language } = useTranslation();
  const load = notesPacks["./notes-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["notes-copy", language],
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
