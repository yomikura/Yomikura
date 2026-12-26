import { useTranslation } from "../hooks/useTranslation";
import type { updateFailure } from "../utils/updateFailure";

export function AppUpdateError({ error }: { error: ReturnType<typeof updateFailure> }) {
  const { t, language } = useTranslation();
  const explanation = t(error.key);
  return <div className="text-xs leading-normal text-red-300" role="alert">
    <p>{language === "en" || explanation === error.key ? error.message : explanation}</p>
    <a className="underline" href="https://github.com/Yumekaz/Yomikura/releases/latest" target="_blank" rel="noopener noreferrer">{t("room_official")}</a>
    <details className="mt-2"><summary>{t("room_details")}</summary><pre className="whitespace-pre-wrap break-all">{error.details}</pre></details>
  </div>;
}
