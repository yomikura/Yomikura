import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./recovery-en";

export const recoveryPacks = import.meta.glob<typeof english>(
  ["./recovery-*.ts", "!./recovery-en.ts"], { import: "default" },
);

export function useRecoveryCopy() {
  const { language } = useTranslation();
  const load = recoveryPacks["./recovery-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["recovery-copy", language],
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
