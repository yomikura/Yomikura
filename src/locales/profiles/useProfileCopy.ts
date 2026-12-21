import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./profiles-en";

export const profilesPacks = import.meta.glob<typeof english>(
  ["./profiles-*.ts", "!./profiles-en.ts"], { import: "default" },
);

export const unsupportedLogin = english.loginVersion;

export function useProfileCopy(active: boolean) {
  const { language } = useTranslation();
  const load = profilesPacks["./profiles-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["profiles-copy", language],
    queryFn: () => load(),
    enabled: active && !!load,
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
