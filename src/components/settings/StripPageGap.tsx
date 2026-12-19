import type { CSSProperties } from "react";
import { MAX_STRIP_PAGE_GAP } from "../../stores/readerExperience";
import { useTranslation } from "../../hooks/useTranslation";

export function StripPageGap({ id, value, onChange }: { id?: string; value: number; onChange: (gap: number) => void }) {
  const { t } = useTranslation();
  const label = value === 0 ? t("reader_no_gap") : `${value} px`;
  return <ReaderRange id={id} label={t("reader_gap")} value={value} display={label}
    description={value === 0 ? label : t("reader_pixels", { count: value })}
    min={0} max={MAX_STRIP_PAGE_GAP} onChange={onChange} bubble />;
}

type ReaderRangeProps = {
  id?: string;
  label: string;
  name?: string;
  display: string;
  description?: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  bubble?: boolean;
  pace?: boolean;
};

export function ReaderRange({ id, label, name, display, description, min, max, value, onChange, bubble, pace }: ReaderRangeProps) {
  const progress = { "--gap-progress": ((value - min) / (max - min) * 100) + "%" } as CSSProperties;
  return (
    <label className={bubble ? "yomi-preference-slider yomi-gap-slider" : "reader-range yomi-gap-slider"}>
      {label}
      <span aria-hidden="true">{display}</span>
      <span className="yomi-gap-control" style={progress}>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          value={value}
          data-pace={pace ? "" : undefined}
          aria-label={name ?? label}
          aria-valuetext={description ?? display}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
        <span className="yomi-gap-track" aria-hidden="true">
          {bubble && <span className="yomi-gap-value">{value}</span>}
        </span>
      </span>
    </label>
  );
}
