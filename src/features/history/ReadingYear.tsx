import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { readingSummary, readingYears } from "./readingYears";
import type { HistoryItem } from "./historyModel";
import "./readingYear.css";

export default function ReadingYear({ chapters, partial, close }: {
  chapters: HistoryItem[]; partial: boolean; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { t, language } = useTranslation();
  const selected = useRef<HTMLButtonElement>(null);
  const [chosen, setYear] = useState<number>();
  const [month, setMonth] = useState<number>();
  const years = useMemo(() => readingYears(chapters), [chapters]);
  const keys = [...years.keys()].sort((a,b) => b-a);
  const year = chosen !== undefined && years.has(chosen) ? chosen : keys[0];
  const index = keys.indexOf(year);
  const summary = useMemo(() => readingSummary(years.get(year) ?? [], month), [years,year,month]);
  const peak = Math.max(1, ...summary.months);
  const number = new Intl.NumberFormat(language);
  const long = new Intl.DateTimeFormat(language, { month: "long" });
  const short = new Intl.DateTimeFormat(language, { month: "short" });
  const change = (next: number) => { setYear(next); setMonth(undefined); };
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return createPortal(<dialog ref={dialog} className="reading-year" aria-modal="true" aria-labelledby={title}
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div>
      <header>
        <div>
          <h2 id={title}>{t("year_review")}</h2>
          {year && <div className="year-picker">
            <button type="button" className="yomi-icon-button" aria-label={t("year_older")}
              aria-disabled={index+1>=keys.length} onClick={()=>index+1<keys.length && change(keys[index+1])}><ChevronLeft /></button>
            <strong>{year}</strong>
            <button type="button" className="yomi-icon-button" aria-label={t("year_newer")}
              aria-disabled={index<=0} onClick={()=>index>0 && change(keys[index-1])}><ChevronRight /></button>
          </div>}
        </div>
        <button autoFocus className="yomi-icon-button" aria-label={t("close")} onClick={close}><X /></button>
      </header>
      <div className="year-content">
        {!year ? <p role="status">{t("history_no_matches")}</p> : <>
          <div aria-live="polite" aria-atomic="true">
            <span className="sr-only">{year} {month!==undefined && long.format(new Date(year,month,1))}</span>
            <dl>{[[t("year_books"),summary.titles],[t("reader_chapter_picker"),summary.count],[t("year_days"),summary.days]].map(([label,value]) =>
              <div key={label}><dt>{label}</dt><dd>{number.format(Number(value))}</dd></div>)}</dl>
          </div>
          <div className="year-sub"><h3>{t("year_months")}</h3>
            {month!==undefined && <button className="yomi-text-link" onClick={()=>{selected.current?.focus(); setMonth(undefined);}}>{t("clear_filters")}</button>}
          </div>
          <div className="year-months">
            {summary.months.map((value,i)=>{
              const date = new Date(year,i,1);
              return <button key={i} ref={month===i?selected:null} disabled={!value} aria-pressed={month===i}
                aria-label={long.format(date)+" · "+number.format(value)}
                onClick={()=>setMonth(month===i?undefined:i)}>
                <span>{number.format(value)}</span>
                <i aria-hidden="true" style={{height:value ? Math.max(3, value/peak*82) : 0}} />
                <small>{short.format(date)}</small>
              </button>;
            })}
          </div>
          <h3>{t("year_titles")}{month!==undefined && " · "+long.format(new Date(year,month,1))}</h3>
          <ol>{summary.top.map(book=><li key={book.id}>
            <bdi>{book.title}</bdi><span>{number.format(book.count)} <span className="sr-only">{t("reader_chapter_picker")}</span></span>
          </li>)}</ol>
        </>}
        <p>{t("year_scope")}</p>
        {partial && <p role="status">{t("year_partial")}</p>}
      </div>
    </div>
  </dialog>, document.querySelector(".yomi-privacy-content") ?? document.body);
}
