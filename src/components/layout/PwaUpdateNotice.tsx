import { useTranslation } from "../../hooks/useTranslation";
import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
export function PwaUpdateNotice() {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (import.meta.env.DEV || !("serviceWorker" in navigator)) return;
    let active = true; let cleanup = () => {};
    const inspect = async () => {
      const registration = await navigator.serviceWorker.getRegistration(); if (!active || !registration) return;
      cleanup(); const check = () => { if (active) setReady(!!registration.waiting && !!navigator.serviceWorker.controller); };
      const install = () => { check(); registration.installing?.addEventListener("statechange", check); };
      registration.addEventListener("updatefound", install); install();
      cleanup = () => { registration.removeEventListener("updatefound", install); registration.installing?.removeEventListener("statechange", check); };
    };
    void inspect().catch(() => undefined); window.addEventListener("yomikura:sw-ready", inspect);
    return () => { active = false; cleanup(); window.removeEventListener("yomikura:sw-ready", inspect); };
  }, []);
  return ready ? <aside role="status" className="web-release">
    <BookOpen aria-hidden="true"/>
    <div><strong>{t("notice_pwa")}</strong><p>{t("notice_pwa_hint")}</p></div>
  </aside> : null;
}
