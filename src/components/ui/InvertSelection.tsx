import { useEffect, useRef } from "react";
import { useTranslation } from "../../hooks/useTranslation";

export function InvertSelection({disabled, invert}: {disabled: boolean; invert: () => void}) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const button = trigger.current;
      if (!button || button.disabled || !event.ctrlKey || event.key.toLowerCase() !== "i" ||
          event.altKey || event.metaKey || event.shiftKey || event.isComposing || event.defaultPrevented ||
          button.closest('[inert],[aria-hidden="true"]') ||
          document.querySelector('dialog[open],[aria-modal="true"],[role="menu"],[role="listbox"],.yomi-privacy-curtain')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable ||
          target.closest('input:not([type="checkbox"]),textarea,select,[role="textbox"],[role="combobox"]'))) return;
      event.preventDefault();
      if (!event.repeat) button.click();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  return <button type="button" ref={trigger} className="yomi-button yomi-button-secondary"
    disabled={disabled} aria-keyshortcuts="Control+i" data-tooltip={t("invert_visible")+" · Ctrl+I"} onClick={invert}>
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" width="16" height="16">
      <path d="M3 6h14l-3-3M17 14H3l3 3"/>
    </svg>
    {t("invert_visible")}
  </button>;
}
