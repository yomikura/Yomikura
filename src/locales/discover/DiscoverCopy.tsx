import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "../../hooks/useTranslation";
import english from "./discover-en";

export const discoverPacks = import.meta.glob<typeof english>(
  ["./discover-*.ts", "!./discover-en.ts"], { import: "default" },
);

// One observer per route, even on a catalog page with hundreds of cards.
const Copy = createContext(english);
export function DiscoverCopy({ children }: { children: ReactNode }) {
  const { language } = useTranslation();
  const load = discoverPacks["./discover-" + language + ".ts"];
  const { data } = useQuery({
    queryKey: ["discover-copy", language],
    queryFn: () => load(),
    enabled: !!load,
    staleTime: Infinity,
    retry: false,
  });
  return <Copy.Provider value={data ?? english}>{children}</Copy.Provider>;
}

export function useDiscoverCopy() {
  return useContext(Copy);
}

// A source name can itself contain a replacement token.
export function named(label: string, name: string) {
  return label.replace("{name}", () => name);
}

export function languageLabel(copy: typeof english, code: string) {
  return code === "localsourcelang" ? copy.local : code === "all" ? copy.multi : code.toUpperCase();
}
