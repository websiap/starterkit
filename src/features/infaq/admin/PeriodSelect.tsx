/** @jsxImportSource react */

import { useLocation, useNavigate } from "react-router-dom";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ui/components/select";

export const PERIODS = [
  ["semua", "Semua waktu"],
  ["bulan-ini", "Bulan ini"],
  ["30-hari", "30 hari terakhir"],
  ["tahun-ini", "Tahun ini"],
  ["tahun-lalu", "Tahun lalu"],
] as const;

export type Period = (typeof PERIODS)[number][0];

/** Switches the `periode` query param, keeping the rest. */
export function PeriodSelect({ value, id = "periode" }: { value: Period; id?: string }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <label htmlFor={id} className="sr-only">
        Periode
      </label>
      <Select
        value={value}
        onValueChange={(v) => {
          const p = new URLSearchParams(search);
          if (v === "semua") p.delete("periode");
          else p.set("periode", v);
          const s = p.toString();
          void navigate(`${pathname}${s ? `?${s}` : ""}`);
        }}
      >
        <SelectTrigger id={id} className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {PERIODS.map(([v, label]) => (
            <SelectItem key={v} value={v}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}
