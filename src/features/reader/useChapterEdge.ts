import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ReaderMode } from "../../stores/useSettingsStore";
import { atPageEdge } from "./useVerticalPager";

type Options = {
  surface: RefObject<HTMLDivElement>;
  mode: ReaderMode;
  position: string;
  flow: boolean;
  start: boolean;
  end: boolean;
  blocked: boolean;
};

// A boundary has no page number of its own. The last real image keeps
// its cursor, completion rules and zoom while the notice is open.
export function useChapterEdge({surface, mode, position, flow, start, end, blocked}: Options) {
  const [requested, set] = useState<-1 | 0 | 1>(0);
  const enabled = !blocked && mode !== "WEBTOON";
  const edge = enabled && (requested < 0 ? start : end) ? requested : 0;
  const vertical = mode === "VERTICAL";
  const rtl = mode === "RTL";
  const side = !edge ? undefined : vertical ? edge < 0 ? "top" : "bottom"
    : (edge < 0) !== rtl ? "left" : "right";
  const close = useCallback(() => {
    set(0);
    surface.current?.focus({preventScroll:true});
  }, [surface]);
  const state = useRef({start, end, edge});
  useLayoutEffect(() => { state.current = {start, end, edge}; });
  useLayoutEffect(() => { set(0); }, [position, mode, flow, blocked]);
  useLayoutEffect(() => {
    if (requested && !edge) set(0);
    if (edge) window.scrollTo({top:0, behavior:"instant"});
  }, [requested, edge]);

  useLayoutEffect(() => {
    const node = surface.current;
    const reader = node?.parentElement;
    if (!enabled || !node || !reader) return;
    const events = new AbortController();
    const options = {capture:true, signal:events.signal};
    const atLimit = (dir: -1 | 1) => {
      const rail = node.querySelector<HTMLElement>("[data-horizontal-strip]");
      if (!rail) return atPageEdge(node, dir);
      const x = Math.abs(rail.scrollLeft);
      return dir < 0 ? x < 1 : x + rail.clientWidth >= rail.scrollWidth - 1;
    };
    const eligible = (target: EventTarget | null) => target instanceof Element &&
      (node.contains(target) || !!target.closest(".reader-boundary")) &&
      !target.closest("button,a,input,select,textarea,[role=dialog]") &&
      !reader.querySelector(".reader-warnings > *,[aria-modal=true]");
    const move = (dir: -1 | 1) => {
      const current = state.current;
      if (current.edge) {
        if (dir !== current.edge) close();
        return true;
      }
      if (!(dir < 0 ? current.start : current.end) || !atLimit(dir)) return false;
      set(dir);
      return true;
    };
    // A momentum tail must not reveal a notice on landing, or turn the
    // page underneath it after dismissal. Vertical turns use useVerticalPager.
    let time = -Infinity, handled = false;
    reader.addEventListener("wheel", event => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !eligible(event.target)) return;
      const panel = (event.target as Element).closest(".reader-boundary");
      if (panel && panel.scrollHeight > panel.clientHeight) return;
      const x = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if ((vertical && x) || (!x && !event.deltaY)) return;
      const now = performance.now();
      if (now - time > 160) {
        const delta = x ? event.deltaX * (rtl ? -1 : 1) : event.deltaY;
        handled = (!vertical || !!state.current.edge) && move(delta > 0 ? 1 : -1);
      }
      time = now;
      if (handled || state.current.edge) { event.preventDefault(); event.stopPropagation(); }
    }, {...options, passive:false});

    // Native overflow owns the row. Only take an outward swipe which
    // began at its limit, or a return swipe on an exposed boundary.
    let origin: {x:number; y:number; first:boolean; last:boolean} | undefined;
    reader.addEventListener("touchstart", event => {
      origin = undefined;
      if ((!flow && !state.current.edge) || event.touches.length !== 1 || !eligible(event.target)) return;
      origin = {x:event.touches[0].clientX, y:event.touches[0].clientY, first:atLimit(-1), last:atLimit(1)};
    }, options);
    reader.addEventListener("touchcancel", () => { origin = undefined; }, options);
    reader.addEventListener("touchend", event => {
      const from = origin;
      origin = undefined;
      if (!from || event.touches.length || !event.changedTouches.length) return;
      const dx = (from.x - event.changedTouches[0].clientX) * (rtl ? -1 : 1);
      const dy = from.y - event.changedTouches[0].clientY;
      const delta = vertical ? dy : dx;
      if (Math.abs(delta) < Math.max(52, Math.abs(vertical ? dx : dy) * 1.4)) return;
      if ((state.current.edge || (delta > 0 ? from.last : from.first)) && move(delta > 0 ? 1 : -1)) event.stopPropagation();
    }, options);
    return () => events.abort();
  }, [enabled, flow, rtl, vertical, close, surface]);
  return {edge, side, set, close};
}
