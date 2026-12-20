import type { Stage } from "../../components/source/migrationJournal";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./migration-en";

export const migrationPacks = import.meta.glob<typeof english>(
  ["./migration-*.ts", "!./migration-en.ts"], { import: "default" },
);

export function useMigrationCopy(active = true) {
  const { language } = useTranslation();
  const load = migrationPacks["./migration-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["migration-copy", language],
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
  // Translate only at render time. Journal stages and match reasons are stable identifiers.
  const stages: Record<Stage, string> = {
    "Adding destination": copy.adding,
    "Copying chapters": copy.copyChapters,
    "Copying collections": copy.copyCollections,
    "Copying notes": copy.copyNotes,
    "Copying extras": copy.copyExtras,
    "Verifying copy": copy.verifying,
    "Removing original": copy.removing,
  };
  return { copy, message, stages };
}
