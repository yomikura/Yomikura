import { useTranslation } from "../../hooks/useTranslation";
import { useState } from "react";
import { ThemedSelect } from "../../components/ui/ThemedSelect";

// Only bound the rendered rows. Filter the complete catalog before paging.
export function useChapterGroups<T extends { id: number | string }>(
  chapters: readonly T[], scope: string, activeId?: number, disabled = false,
) {
  const {t}=useTranslation();
  const [choice, choose] = useState({ scope: "", index: 0 });
  const size = chapters.length > 1000 ? 200 : Math.max(1, chapters.length);
  const count = Math.ceil(chapters.length / size);
  const initial = activeId == null ? 0 : Math.floor(chapters.findIndex(item => Number(item.id) === activeId) / size);
  const index = Math.max(0, Math.min(count - 1, choice.scope === scope ? choice.index : initial));
  const start = index * size;
  const change = (index: number) => choose({ scope, index });
  const button = (step: -1 | 1) => {
    const next=index+step;
    return <button type="button" className="yomi-icon-button" disabled={disabled || next<0 || next>=count}
      aria-label={t(step<0?"ranges_prev":"ranges_next")} onClick={event=>{
        // The pressed arrow becomes disabled at either edge. Keep the range
        // selector reachable instead of letting keyboard focus fall to body.
        if(next===0 || next===count-1)
          event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="combobox"]')?.focus({preventScroll:true});
        change(next);
      }}>{step<0?"←":"→"}</button>;
  };
  const pager = count > 1 && <div role="group" aria-label={t("ranges_range")} className="flex min-w-0 items-center gap-2">
    {button(-1)}
    <ThemedSelect className="yomi-field" aria-label={t("ranges_range")} value={String(index)} onValueChange={value => change(Number(value))} disabled={disabled}>
      {Array.from({ length: count }, (_, i) => <option key={i} value={i}>
        {t("ranges_position",{first:i*size+1,last:Math.min(chapters.length,(i+1)*size),total:chapters.length})}
      </option>)}
    </ThemedSelect>
    {button(1)}
  </div>;
  return { index, pager, rows: count > 1 ? chapters.slice(start, start + size) : chapters };
}