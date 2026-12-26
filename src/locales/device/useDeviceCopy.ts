import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./device-en";

export const devicePacks = import.meta.glob<typeof english>(
  ["./device-*.ts", "!./device-en.ts"], { import: "default" },
);

export function useDeviceCopy() {
  const { language, t } = useTranslation();
  const load = devicePacks["./device-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["device-copy", language],
    queryFn: () => load(),
    enabled: !!load,
    staleTime: Infinity,
    retry: false,
  });
  return { copy: data ?? english, language, t };
}
