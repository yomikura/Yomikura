import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";

interface Props {
  label: string;
  buttonRef?: React.RefObject<HTMLButtonElement>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
  panelClass?: string;
  tooltip?: string;
}

export function LibraryToolbarPanel({ buttonRef, label, open, onOpenChange, trigger, children, panelClass = "", tooltip }: Props) {
  const id = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const fallback = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? fallback;
  const panel = useRef<HTMLDivElement>(null);
  const changeOpen = useRef(onOpenChange);
  changeOpen.current = onOpenChange;

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    element.inert = !open;
    if (!open) return;
    // The shelf toolbar can sit beneath a large Continue reading card
    // or be pinned to the top. Re-evaluate available room as it moves.
    const fit=()=>{
      const rect=button.current?.getBoundingClientRect();
      if(!rect || getComputedStyle(element).position==="fixed"){
        element.style.removeProperty("max-height");
        element.style.removeProperty("top");
        element.style.removeProperty("bottom");
        return;
      }
      const below=innerHeight-rect.bottom-20, above=rect.top-20;
      const up=below<Math.min(360,element.scrollHeight) && above>below;
      element.style.top=up?"auto":"";
      element.style.bottom=up?"calc(100% + 8px)":"";
      element.style.maxHeight="min(540px, 65dvh, "+Math.max(100,up?above:below)+"px)";
    };
    fit();
    element.focus({ preventScroll: true });
    window.addEventListener("scroll",fit,{passive:true});
    window.addEventListener("resize",fit);
    return ()=>{
      window.removeEventListener("scroll",fit);
      window.removeEventListener("resize",fit);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && !anchor.current?.contains(target) &&
          !target.closest(".yomi-select-popup,[data-radix-focus-guard]")) changeOpen.current(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  return <div ref={anchor} className="yomi-toolbar-anchor" onKeyDown={(event) => {
    if (!open || event.defaultPrevented || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    button.current?.focus({ preventScroll: true });
    onOpenChange(false);
  }}>
    <button ref={button} type="button" className="yomi-toolbar-button" aria-label={label} data-tooltip={tooltip ?? ""}
      aria-controls={id} aria-expanded={open} onClick={() => onOpenChange(!open)}>
      {trigger}
    </button>
    <div ref={panel} id={id} role="region" aria-label={label} tabIndex={-1}
      className={"yomi-toolbar-panel " + panelClass} hidden={!open} aria-hidden={!open}>
      {children}
    </div>
  </div>;
}
