import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSettingsStore } from "../stores/useSettingsStore";
import { validBookShortcutToken } from "../features/manga/bookShortcuts";
import { openStoreInvitation, useExternalOpen } from "./externalOpen";
import { stageSharedSearchDraft } from "./sharedSearchDraft";

import { quickOwner } from "./quickDraft";
import { useFeedback } from "../components/ui/FeedbackProvider";

type DesktopDestination = string | {alertaction:{token:string;action:string}} | { notification: string } | { book: string } | { store: string } | { search: string | null } | { backup: { name: string; id: number } };

const destinations = new Map([
  ["serverqueue", "/downloads#server"], ["backupsettings", "/settings/backup"], ["noticesettings", "/settings/library#system-notifications"],
  ["library", "/library"], ["updates", "/updates"], ["history", "/history"],
  ["discover", "/browse/sources"], ["extensions", "/extensions"], ["downloads", "/downloads"],
]);

export default function DesktopLaunch() {
  const navigate = useNavigate();
  const { confirm, notify } = useFeedback();
  const { pathname, hash } = useLocation();
  const ready = useSettingsStore((state) => state.hasHydrated);
  const route = useRef({ navigate, pathname, hash });
  route.current = { navigate, pathname, hash };

  useEffect(() => {
    if (!ready) return;
    let mounted = true;
    let unsubscribe: (() => void) | undefined;
    void (async () => {
      const [{ invoke }, { listen }] = await Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event")]);
      if (!mounted) return;
      let requests = Promise.resolve();
      const openPending = () => {
        requests = requests.then(async () => {
          if (!mounted) return;
          const destination = await invoke<DesktopDestination | null>("take_desktop_destination");
          if (!mounted || !destination) return;
          let path;
          if (typeof destination === "string") path = destinations.get(destination);
          else if ("alertaction" in destination) {
            window.dispatchEvent(new CustomEvent("yomikura:toast-action",{detail:destination.alertaction}));
            return;
          } else if ("notification" in destination) {
            const target = destinations.get(destination.notification);
            const owner = quickOwner();
            const paused = () => {
              const {incognito,privacyCurtain} = useSettingsStore.getState().experience;
              return !owner || owner !== quickOwner() || incognito || privacyCurtain || !mounted;
            };
            if (!target || paused()) return;
            if (document.querySelector("dialog[open],[data-yomi-confirm],[data-yomi-text-request]")) {
              notify("Finish this dialog before opening activity.");
              return;
            }
            if (/^\/(reader|settings|manga|read)(\/|$)/.test(route.current.pathname) ||
                document.querySelector('[aria-modal="true"],input:focus,textarea:focus,[contenteditable]:focus')) {
              if (!await confirm({title:"Open this notification?", detail:"Leaving this screen may discard unfinished edits.", confirmLabel:"Open",cancelLabel:"Stay here"})) return;
            }
            if (!paused()) route.current.navigate(target);
            return;
          } else if ("search" in destination) {
            stageSharedSearchDraft(destination.search);
            route.current.navigate("/browse/search");
            return;
          } else if ("backup" in destination) {
            const { name, id } = destination.backup;
            useExternalOpen.setState({
              kind: "backup", name, read: async () => new File([await invoke<ArrayBuffer>("read_opened_backup", { id })], name),
              discard: () => { void invoke("discard_opened_backup", { id }).catch(() => undefined); },
            }, true);
            path = "/settings/backup";
          } else if ("store" in destination) {
            useExternalOpen.setState(openStoreInvitation(destination.store), true);
            path = "/extensions/repos";
          } else if (validBookShortcutToken(destination.book)) path = `/open-book#${destination.book}`;
          if (path && route.current.pathname + route.current.hash !== path) route.current.navigate(path);
        }).catch(console.error);
      };
      unsubscribe = await listen("yomikura-destination-ready", openPending);
      if (mounted) openPending();
      else unsubscribe();
    })().catch(console.error);
    return () => { mounted = false; unsubscribe?.(); };
  }, [ready,confirm,notify]);

  return null;
}
