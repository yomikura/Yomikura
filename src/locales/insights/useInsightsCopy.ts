import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./insights-en";

export const insightPacks = import.meta.glob<typeof english>(
  ["./insights-*.ts", "!./insights-en.ts"], { import: "default" },
);

export function useInsightsCopy() {
  const { language } = useTranslation();
  const load = insightPacks["./insights-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["insights-copy", language],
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
  return { language, copy, message };
}
