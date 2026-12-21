import { archiveSections } from "../../api/suwayomi/backupFlags";
import type { RestoreFlags } from "../../api/suwayomi/backupUpload";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./backup-en";

export const backupPacks = import.meta.glob<typeof english>(
  ["./backup-*.ts", "!./backup-en.ts"], { import: "default" },
);

export function useBackupCopy() {
  const { t, language } = useTranslation();
  const load = backupPacks["./backup-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["backup-copy", language],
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
  const sectionName = (key: keyof RestoreFlags, books: boolean) => {
    const labels: Record<keyof RestoreFlags, string> = {
      includeManga: t("restore_books"),
      includeCategories: books ? copy.memberships : t("restore_categories"),
      includeChapters: copy.chapterProgress,
      includeHistory: t("restore_history_label"),
      includeTracking: copy.links,
      includeClientData: t("restore_client_data"),
      includeServerSettings: copy.server,
    };
    return labels[key];
  };
  const describe = (flags: RestoreFlags) => archiveSections.filter(([key]) => flags[key])
    .map(([key]) => sectionName(key, flags.includeManga)).join(language === "zh" || language === "ja" ? "、" : ", ");
  return { copy, message, sectionName, describe };

}
