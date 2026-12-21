import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./sync-en";

export type SyncCopy = typeof english;
export const syncPacks = import.meta.glob<SyncCopy>(
  ["./sync-*.ts", "!./sync-en.ts"], { import: "default" },
);

// Only manual sync tools need these messages. Keep their confirmations
// usable even if the optional language file is unavailable.
export function useSyncCopy() {
  const { language } = useTranslation();
  const load = syncPacks["./sync-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["manual-sync-copy", language], queryFn: () => load(),
    enabled: !!load, staleTime: Infinity, retry: false,
  });
  return data ?? english;
}
