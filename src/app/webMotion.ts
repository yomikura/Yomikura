import { useSettingsStore } from "../stores/useSettingsStore";
import { quickOwner } from "./quickDraft";
import { isPrimaryClick } from "./BookNavigation";

// Animate the destination's own cover. No screenshot, duplicate fetch, cached
// cover data, extra history entry or dependency on the lifetime of a thumbnail.
export function installWebMotion() {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  const disabled = () => {
    const { reducedMotion, experience } = useSettingsStore.getState();
    return reducedMotion || media.matches || experience.incognito || experience.privacyCurtain || document.hidden;
  };
  let cancel = () => {};
  const stop = () => cancel();
  const onClick = (event: MouseEvent) => {
    stop();
    if (disabled() || !isPrimaryClick(event) || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[data-book-link].yomi-book, a.yomi-book-back");
    if (!link || link.target || link.closest("dialog,[inert]")) return;
    const leaving = link.closest<HTMLElement>("[data-room-book]");
    const id = leaving?.dataset.roomBook ?? link.dataset.bookLink;
    const from = leaving?.querySelector(".yomi-manga-cover") ?? link.querySelector(".yomi-book-cover");
    const source = from?.querySelector("img");
    if (!source?.naturalWidth || source.currentSrc.includes("missing-cover")) return;
    if (!from || !id || !/^\d+$/.test(id)) return;
    const owner = quickOwner();
    const rect = from.getBoundingClientRect();
    if (!owner || !rect.width || rect.top < 0 || rect.bottom > innerHeight) return;
    const selector = leaving ? `a.yomi-book[data-book-link="${id}"] .yomi-book-cover` : `[data-room-book="${id}"] .yomi-manga-cover`;
    const started = performance.now();
    let animation: Animation | undefined;
    let frame = 0;
    const abort = () => {
      cancelAnimationFrame(frame);
      animation?.cancel();
      if (cancel === abort) cancel = () => {};
    };
    cancel = abort;
    const settle = () => {
      if (disabled() || performance.now() - started > 650) return abort();
      const target = document.querySelector<HTMLElement>(selector);
      const image = target?.querySelector("img");
      if (!target || !image?.complete || !image.naturalWidth) {
        frame = requestAnimationFrame(settle);
        return;
      }
      const end = target.getBoundingClientRect();
      if (owner !== quickOwner() || !end.width || end.top < 0 || end.bottom > innerHeight ||
          target.closest("[inert]") || image.currentSrc.includes("missing-cover")) return abort();
      const x = rect.left - end.left, y = rect.top - end.top;
      animation = target.animate([
        { transform: `translate(${x}px,${y}px) scale(${rect.width/end.width})`, opacity: .72 },
        { transform: "none", opacity: 1 },
      ], { duration: 230, easing: "cubic-bezier(.2,.75,.22,1)" });
      animation.onfinish = () => { if (cancel === abort) cancel = () => {}; };
    };
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(settle); });
  };
  const interrupts = ["keydown", "pointerdown", "wheel", "resize"] as const;
  interrupts.forEach(type => window.addEventListener(type, stop, true));
  window.addEventListener("blur", stop);
  media.addEventListener("change", stop);
  document.addEventListener("visibilitychange", stop);
  document.addEventListener("click", onClick, true);
  const unsubscribe = useSettingsStore.subscribe((next, prev) => {
    if (next.activeProfileId !== prev.activeProfileId || next.serverBaseUrl !== prev.serverBaseUrl ||
        next.mockMode !== prev.mockMode || disabled()) stop();
  });
  return () => {
    stop();
    unsubscribe();
    interrupts.forEach(type => window.removeEventListener(type, stop, true));
    window.removeEventListener("blur", stop);
    media.removeEventListener("change", stop);
    document.removeEventListener("visibilitychange", stop);
    document.removeEventListener("click", onClick, true);
  };
}
