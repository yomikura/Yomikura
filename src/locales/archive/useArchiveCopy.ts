import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./archive-en";

export const archivePacks = import.meta.glob<typeof english>(
  ["./archive-*.ts", "!./archive-en.ts"], { import: "default" },
);

export function useArchiveCopy() {
  const { language } = useTranslation();
  const load = archivePacks["./archive-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["archive-copy", language],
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
