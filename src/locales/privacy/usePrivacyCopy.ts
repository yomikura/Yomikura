import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./privacy-en";

export const privacyPacks = import.meta.glob<typeof english>(
  ["./privacy-*.ts", "!./privacy-en.ts"], { import: "default" },
);

export function usePrivacyCopy() {
  const { language } = useTranslation();
  const load = privacyPacks["./privacy-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["privacy-copy", language],
    queryFn: () => load(),
    enabled: !!load,
    staleTime: Infinity,
    retry: false,
  });
  return data ?? english;
}
