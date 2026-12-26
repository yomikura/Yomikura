import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./identity-en";

export const identityPacks = import.meta.glob<typeof english>(
  ["./identity-*.ts", "!./identity-en.ts"], { import: "default" },
);

export function useIdentityCopy() {
  const { language } = useTranslation();
  const load = identityPacks["./identity-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["identity-copy", language],
    queryFn: () => load(),
    enabled: !!load,
    staleTime: Infinity,
    retry: false,
  });
  return { copy: data ?? english, language };
}
