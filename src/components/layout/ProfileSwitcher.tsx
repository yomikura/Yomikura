import { useTranslation } from "../../hooks/useTranslation";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Server } from "lucide-react";
import { ThemedSelect } from "../ui/ThemedSelect";
import { useSettingsStore } from "../../stores/useSettingsStore";

export function ProfileSwitcher({ onSwitch }: { onSwitch?: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { profiles, activeProfileId, setActiveProfileId } = useSettingsStore();
  const queryClient = useQueryClient();

  if (profiles.length <= 1) return null;

  return (
    <div className="flex items-center gap-2 rounded-lg bg-ink-950/60 border border-white/5 hover:border-yomi-jade/30 px-2.5 py-1.5 text-xs text-slate-400 transition-[border-color,background-color] duration-150 shadow-sm">
      <Server className="h-3.5 w-3.5 text-yomi-jade shrink-0" aria-hidden="true" />
      <ThemedSelect
        aria-label={t("notice_profile")}
        value={activeProfileId}
        onValueChange={(value) => {
          if (value !== activeProfileId && pathname.startsWith("/browse/")) navigate("/browse/sources", { replace: true });
          setActiveProfileId(value);
          queryClient.clear();
          onSwitch?.();
        }}
        className="flex-1 bg-transparent text-slate-300 outline-none font-medium cursor-pointer"
      >
        {profiles.map((p) => (
          <option key={p.id} value={p.id} className="bg-ink-900 text-slate-200">
            {p.name}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
}
