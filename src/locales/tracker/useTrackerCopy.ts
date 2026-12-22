import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./tracker-en";

export const trackerPacks = import.meta.glob<typeof english>(
  ["./tracker-*.ts", "!./tracker-en.ts"], { import: "default" },
);

export function useTrackerCopy() {
  const { language, t } = useTranslation();
  const load = trackerPacks["./tracker-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["book-tracker-copy", language], queryFn: () => load(),
    enabled: !!load, staleTime: Infinity, retry: false,
  });
  const labels = data ?? english;
  const named = (key: keyof typeof english, name: string) => labels[key].replace("{name}", () => name);
  return { labels, language, t, named };
}
