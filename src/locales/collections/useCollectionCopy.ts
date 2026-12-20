import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./collections-en";

export const collectionPacks = import.meta.glob<typeof english>(
  ["./collections-*.ts", "!./collections-en.ts"], { import: "default" },
);

export function useCollectionCopy() {
  const { language } = useTranslation();
  const load = collectionPacks["./collections-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["collections-copy", language],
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
