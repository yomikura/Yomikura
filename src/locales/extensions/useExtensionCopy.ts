import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./extensions-en";

export const extensionPacks = import.meta.glob<typeof english>(
  ["./extensions-*.ts", "!./extensions-en.ts"], { import: "default" },
);

export function useExtensionCopy() {
  const { language } = useTranslation();
  const load = extensionPacks["./extensions-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["extensions-copy", language],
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
