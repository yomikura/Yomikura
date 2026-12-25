import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./imports-en";

export const importPacks = import.meta.glob<typeof english>(
  ["./imports-*.ts", "!./imports-en.ts"], { import: "default" },
);

export function useImportCopy() {
  const { language } = useTranslation();
  const load = importPacks["./imports-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["local-import-copy", language], queryFn: () => load(),
    enabled: !!load, staleTime: Infinity, retry: false,
  });
  const copy = data ?? english;
  return { copy, count: (key: "count" | "success" | "partial", value: number) =>
    copy[key].replace("{count}", value.toLocaleString(language)) };
}
