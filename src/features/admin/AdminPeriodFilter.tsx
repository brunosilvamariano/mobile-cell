"use client";
import { useId } from "react";
import AdminSelect from "./AdminSelect";
import { reportPeriodOptions, resolveReportPeriod, type PeriodPreset } from "./report-period";
import "./admin-period-filter.css";

type Props = {
  value: PeriodPreset;
  onChange: (value: PeriodPreset) => void;
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
};

export default function AdminPeriodFilter({ value, onChange, from, to, onFromChange, onToChange, disabled = false, label = "Período" }: Props) {
  const id = useId(), range = resolveReportPeriod(value, from, to);
  return <div className="admin-period-filter" role="group" aria-label={label}>
    <label className="admin-period-choice"><span>{label}</span><AdminSelect aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value as PeriodPreset)}>{reportPeriodOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</AdminSelect></label>
    {value === "custom" && <>
      <label className="admin-period-date"><span>Data inicial</span><input type="date" value={from} max={to || undefined} disabled={disabled} onChange={event => onFromChange(event.target.value)} aria-describedby={range.error ? id : undefined} aria-invalid={Boolean(range.error) || undefined}/></label>
      <label className="admin-period-date"><span>Data final</span><input type="date" value={to} min={from || undefined} disabled={disabled} onChange={event => onToChange(event.target.value)} aria-describedby={range.error ? id : undefined} aria-invalid={Boolean(range.error) || undefined}/></label>
    </>}
    {(range.error || range.from) && <p id={id} className={"admin-period-caption" + (range.error ? " is-invalid" : "")} role={range.error ? "alert" : undefined}>{range.error || range.label}</p>}
  </div>;
}
