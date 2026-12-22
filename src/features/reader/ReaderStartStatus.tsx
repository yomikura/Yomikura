import { useTranslation } from "../../hooks/useTranslation";
import { useLayoutEffect, useRef } from "react";
import { Info } from "lucide-react";

interface ReaderStartStatusProps {
  chapterName: string;
  firstPageReady: boolean;
  firstPageFailed: boolean;
  offline: boolean;
  failed: boolean;
  loading: boolean;
  knownIndex: number;
  pagedTop?: number;
  stripHeader: number;
}

export function ReaderStartStatus({ chapterName, firstPageReady, firstPageFailed, offline, failed, loading, knownIndex, pagedTop, stripHeader }: ReaderStartStatusProps) {
  const { t } = useTranslation();
  const start = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = start.current;
    if (!node || !stripHeader) return;
    // Keep the strip's height and scroll anchor while the status passes under the title.
    const sync = (top: number) => { node.toggleAttribute("data-obscured", top < stripHeader); };
    sync(node.getBoundingClientRect().top);
    const observer = new IntersectionObserver(([entry]) => sync(entry.boundingClientRect.top), {
      rootMargin: `-${stripHeader}px 0px 0px`, threshold: [0, 1],
    });
    observer.observe(node);
    return () => { observer.disconnect(); node.removeAttribute("data-obscured"); };
  }, [stripHeader]);
  let message: string;
  if (firstPageFailed) message = t("reader_first_failed");
  else if (!firstPageReady) message = t("reader_first_wait");
  else if (offline) message = t("reader_prev_offline");
  else if (failed) message = t("wait_chapters_failed");
  else if (loading) message = t("reader_prev_check");
  else if (knownIndex < 0) message = t("reader_prev_unknown");
  else if (knownIndex > 0) message = t("reader_prev_filtered");
  else message = t("reader_prev_none");

  return <section
    ref={start}
    aria-label={t("reader_start")}
    className={`yomi-reader-start${pagedTop !== undefined ? " yomi-reader-start-paged" : ""}`}
    style={pagedTop !== undefined ? { top: pagedTop + 8 } : undefined}
    onClick={(event) => event.stopPropagation()}
  >
    <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[rgb(var(--yomi-signature))]" />
    <div role="status">
      <p className="break-words font-medium text-slate-100">{chapterName}</p>
      <p className="text-xs leading-5 text-slate-300">{message}</p>
    </div>
  </section>;
}
