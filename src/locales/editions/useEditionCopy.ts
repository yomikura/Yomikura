import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./editions-en";

export const editionPacks = import.meta.glob<typeof english>(
  ["./editions-*.ts", "!./editions-en.ts"], { import: "default" },
);

export function useEditionCopy() {
  const { language } = useTranslation();
  const load = editionPacks["./editions-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["editions-copy", language],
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
  return { copy, message };
}
