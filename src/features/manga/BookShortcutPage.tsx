import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "../../hooks/useTranslation";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { readBookShortcut, shortcutEditionMatches, shortcutLibraryMatches } from "./bookShortcuts";

export default function BookShortcutPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const ready = useSettingsStore((state) => state.hasHydrated);
  const connection = useSettingsStore((state) => state.connectionStatus);
  const testConnection = useSettingsStore((state) => state.testConnection);
  const backend = useProgressBackend();
  const token = location.hash.slice(1);
  const shortcut = readBookShortcut(token);
  const matches = !!shortcut && shortcutLibraryMatches(shortcut, backend);
  const connected = connection === "connected";
  const connecting = connection === "disconnected" || connection === "testing";
  const book = useQuery({
    queryKey: ["open-book-shortcut", token, backend?.key, backend?.libraryId, location.key],
    // The native shortcut can arrive before the managed server starts.
    enabled: ready && matches && connected,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { server, marker, id } = shortcut!;
      await assertLibrarySession(server, marker);
      const sdk = createGraphqlClient(`${server}/api/graphql`, { libraryId: marker }, "live");
      const result = await sdk.RecoverySourceBook({ id }, undefined, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
      await assertLibrarySession(server, marker);
      return shortcutEditionMatches(shortcut!, result.manga);
    },
  });
  const checking = !ready || matches && (connecting || connected && book.isPending);
  const retry = useRef<HTMLButtonElement>(null);
  const library = useRef<HTMLAnchorElement>(null);
  const returnTo = useRef<string>();
  useLayoutEffect(() => {
    if (returnTo.current !== location.key || checking) return;
    returnTo.current = undefined;
    if (document.activeElement === document.body) (retry.current ?? library.current)?.focus();
  }, [checking, location.key, book.fetchStatus]);
  if (checking) return <p className="yomi-workspace" role="status">{t("shortcut_checking")}</p>;
  if (matches && connected && book.data && !book.isError) return <Navigate to={`/manga/${shortcut!.id}`} replace />;
  const needsConnection = !connected || book.isError;
  return <section className="yomi-route-empty">
    <h1>{t("shortcut_unavailable")}</h1>
    <p role="status">{t(!shortcut ? "shortcut_profile"
      : !matches ? "shortcut_library"
      : needsConnection ? "shortcut_network"
      : "shortcut_edition")}</p>
    {matches && needsConnection && <button ref={retry} className="yomi-button yomi-button-secondary" type="button" onClick={() => {
      returnTo.current = location.key;
      if (connected) void book.refetch({cancelRefetch:false});
      else void testConnection();
    }}>{t("shortcut_retry")}</button>}
    <Link ref={library} to="/library" className="yomi-button yomi-button-primary">{t("open_library")}</Link>
  </section>;
}
