/** @jsxImportSource react */

import { Archive, Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ui/components/dialog";
import { Input } from "@/ui/components/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/ui/components/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ui/components/table";
import { cn } from "@/ui/utils";
import type { Flow, TxStatus } from "@/features/infaqlink/payments";
import { adminApi } from "./api";
import { ApplyRow, FilterChip } from "./FilterChip";
import { PAGE_SIZE, type TxQuery, txQueryString } from "@/features/infaqlink/filters";
import { dateTime, dayLabel, FLOW_LABEL, num, rupiah } from "@/features/infaqlink/format";
import type { TxDetailData, TxList } from "./ledger";
import { ListTabs, SearchBox, SortableHead, TableFrame, TablePager } from "./DataTable";
import { TxDetailPanel } from "./TxDetailPanel";
import { useNavigate } from "react-router-dom";
import { useAdminRefresh } from "./queries";
import { Empty, FlowBadge, StatusBadge } from "./ui";

const TABS: [TxStatus | "", string][] = [
  ["", "Semua"],
  ["paid", "Berhasil"],
  ["pending", "Menunggu"],
  ["expired", "Kedaluwarsa"],
  ["failed", "Gagal"],
  ["cancelled", "Dibatalkan"],
];

export interface LinkOption {
  id: string;
  title: string;
}

export function TransactionsView({
  q,
  list,
  detail,
  links,
  archivable,
}: {
  q: TxQuery;
  list: TxList;
  detail: TxDetailData | null;
  links: LinkOption[];
  /** Expired transactions old enough to archive. */
  archivable: number;
}) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const nav = (next: Partial<TxQuery>, keepPage = false) =>
    navigate(`/admin/transaksi${txQueryString({ ...q, ...(keepPage ? {} : { hal: 1 }), ...next })}`);
  const allCount = Object.values(list.statusCounts).reduce((a, b) => a + (b ?? 0), 0);
  // Several statuses picked (only via URL) → no tab is highlighted.
  const activeTab = q.status.length === 0 ? "" : q.status.length === 1 ? q.status[0]! : "*";
  const exportHref = `/api/admin/transaksi/export${txQueryString({ ...q, hal: 1, id: "" })}`;

  return (
    <div className={cn("grid min-h-[calc(100svh-3rem)] lg:grid-cols-[minmax(0,1fr)_360px]", !detail && "lg:grid-cols-1")}>
      <div className="grid min-w-0 content-start gap-4 px-4 py-4 md:px-5 md:py-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight md:text-2xl">Transaksi</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {num(list.total)} transaksi · {rupiah(list.paidSum)} berhasil di filter ini (tanpa voucher)
              {list.archived > 0 && ` · ${num(list.archived)} kedaluwarsa diarsipkan tidak ditampilkan`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {archivable > 0 && <ArchiveExpiredButton count={archivable} onDone={() => refresh()} />}
            <Button asChild variant="default">
              <a href={exportHref} download>
                <Download /> Ekspor CSV
              </a>
            </Button>
          </div>
        </div>

        <ListTabs
          label="Status"
          tabs={TABS.map(([value, label]) => ({ value, label, count: value ? (list.statusCounts[value] ?? 0) : allCount }))}
          value={activeTab as TxStatus | ""}
          onChange={(s) => nav({ status: s ? [s] : [] })}
        />

        <Filters q={q} links={links} nav={nav} />

        {list.data.length === 0 ? (
          <Empty title="Tidak ada transaksi">Ubah atau hapus filter untuk melihat transaksi lain.</Empty>
        ) : (
          <>
            {/* Desktop table */}
            <TableFrame className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHead label="Waktu" active={q.urut === "waktu"} dir={q.arah} onSort={() => nav({ urut: "waktu", arah: q.urut === "waktu" && q.arah === "desc" ? "asc" : "desc" })} />
                    <SortableHead
                      label="Nominal"
                      align="right"
                      active={q.urut === "nominal"}
                      dir={q.arah}
                      onSort={() => nav({ urut: "nominal", arah: q.urut === "nominal" && q.arah === "desc" ? "asc" : "desc" })}
                    />
                    <TableHead>Metode</TableHead>
                    <TableHead>Materi</TableHead>
                    <TableHead className={cn(detail && "hidden 2xl:table-cell")}>Kota</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.map((t) => (
                    <TableRow
                      key={t.id}
                      onClick={() => nav({ id: t.id }, true)}
                      data-state={t.id === q.id ? "selected" : undefined}
                      className="cursor-pointer hover:bg-secondary/60 data-[state=selected]:shadow-[inset_3px_0_0_hsl(var(--primary))]"
                    >
                      <TableCell className="whitespace-nowrap">
                        <a
                          href={`/admin/transaksi${txQueryString({ ...q, id: t.id })}`}
                          onClick={(e) => e.preventDefault()}
                          className="outline-none focus-visible:underline"
                        >
                          {dateTime(t.created_at)}
                        </a>
                      </TableCell>
                      <TableCell className="text-right font-semibold whitespace-nowrap">{rupiah(t.amount)}</TableCell>
                      <TableCell>
                        <FlowBadge flow={t.flow} />
                      </TableCell>
                      <TableCell className="w-full max-w-0 truncate" title={t.link_title || t.target_url}>
                        {t.link_title || <span className="text-muted-foreground">{t.target_url ? t.target_url.replace(/^https?:\/\//, "") : "Tanpa materi"}</span>}
                      </TableCell>
                      <TableCell className={cn("whitespace-nowrap text-muted-foreground", detail && "hidden 2xl:table-cell")}>{t.city || "—"}</TableCell>
                      <TableCell>
                        <StatusBadge status={t.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>

            {/* Phone list */}
            <ul className="grid gap-2 md:hidden">
              {list.data.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => nav({ id: t.id }, true)}
                    className="grid w-full gap-1 rounded-lg border bg-card px-3 py-2.5 text-left active:bg-secondary"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-bold tabular-nums">{rupiah(t.amount)}</span>
                      <StatusBadge status={t.status} />
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {dateTime(t.created_at, false)} · {FLOW_LABEL[t.flow]} · {t.link_title || "Tanpa materi"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            <TablePager page={q.hal} total={list.total} pageSize={PAGE_SIZE} path="/admin/transaksi" query={txQueryString(q)} />
          </>
        )}
      </div>

      {detail && <TxDetailPanel tx={detail} onClose={() => nav({ id: "" }, true)} />}
      {!detail && q.id && (
        <p className="px-5 pb-4 text-sm text-destructive" role="alert">
          Transaksi {q.id} tidak ditemukan.
        </p>
      )}
    </div>
  );
}

function ArchiveExpiredButton({ count, onDone }: { count: number; onDone: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function archive() {
    setBusy(true);
    try {
      const r = await adminApi<{ archived: number }>("/api/admin/transaksi/arsip", { body: {} });
      toast.success(`${num(r.archived)} transaksi kedaluwarsa diarsipkan.`);
      setOpen(false);
      await onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Archive /> Arsipkan kedaluwarsa
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Arsipkan {num(count)} transaksi kedaluwarsa?</DialogTitle>
            <DialogDescription>
              Transaksi yang kedaluwarsa lebih dari 7 hari disembunyikan dari daftar dan ekspor CSV. Data tidak dihapus: konversi di Beranda dan Laporan
              tetap sama, dan kalau pembayaran terlambat masuk, transaksinya muncul lagi sebagai berhasil.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Batal
            </Button>
            <Button type="button" onClick={archive} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              Arsipkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Filters({ q, links, nav }: { q: TxQuery; links: LinkOption[]; nav: (n: Partial<TxQuery>) => void }) {
  const [dari, setDari] = useState(q.dari);
  const [sampai, setSampai] = useState(q.sampai);
  const [flows, setFlows] = useState<Flow[]>(q.flow);
  const [materi, setMateri] = useState(q.materi);
  const [min, setMin] = useState(q.min?.toString() ?? "");
  const [max, setMax] = useState(q.max?.toString() ?? "");

  const dateValue = q.dari || q.sampai ? (q.dari === q.sampai ? dayLabel(q.dari) : `${q.dari ? dayLabel(q.dari) : "…"} – ${q.sampai ? dayLabel(q.sampai) : "…"}`) : null;
  const materiValue = q.materi === "-" ? "Tanpa materi" : q.materi ? (links.find((l) => l.id === q.materi)?.title ?? q.materi) : null;
  const nominalValue = q.min != null || q.max != null ? `${q.min != null ? rupiah(q.min) : "…"} – ${q.max != null ? rupiah(q.max) : "…"}` : null;

  const preset = (days: number | "month") => {
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const from = days === "month" ? `${today.slice(0, 7)}-01` : new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    setDari(from);
    setSampai(today);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterChip label="Tanggal" value={dateValue} onClear={() => nav({ dari: "", sampai: "" })}>
        {(close) => (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" variant="outline" size="sm" onClick={() => preset(1)}>
                Hari ini
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => preset(7)}>
                7 hari
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => preset("month")}>
                Bulan ini
              </Button>
            </div>
            <label className="grid gap-1 text-xs font-medium" htmlFor="f-dari">
              Dari
              <Input id="f-dari" type="date" value={dari} onChange={(e) => setDari(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs font-medium" htmlFor="f-sampai">
              Sampai
              <Input id="f-sampai" type="date" value={sampai} min={dari || undefined} onChange={(e) => setSampai(e.target.value)} />
            </label>
            <ApplyRow
              onApply={() => {
                close();
                nav({ dari, sampai });
              }}
            />
          </div>
        )}
      </FilterChip>

      <FilterChip label="Metode" value={q.flow.length ? q.flow.map((f) => FLOW_LABEL[f]).join(", ") : null} onClear={() => nav({ flow: [] })}>
        {(close) => (
          <fieldset className="grid gap-2">
            <legend className="sr-only">Metode pembayaran</legend>
            {(["qris", "pop", "voucher"] as Flow[]).map((f) => (
              <label key={f} className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[hsl(var(--primary))]"
                  checked={flows.includes(f)}
                  onChange={(e) => setFlows(e.target.checked ? [...flows, f] : flows.filter((x) => x !== f))}
                />
                {FLOW_LABEL[f]}
              </label>
            ))}
            <ApplyRow
              onApply={() => {
                close();
                nav({ flow: flows });
              }}
            />
          </fieldset>
        )}
      </FilterChip>

      <FilterChip label="Materi" value={materiValue} onClear={() => nav({ materi: "" })}>
        {(close) => (
          <div className="grid gap-2">
            <label htmlFor="f-materi" className="text-xs font-medium">
              Materi
            </label>
            {/* Radix Select reserves "" for "no value", so "all" stands in for an empty filter. */}
            <Select value={materi || "all"} onValueChange={(v) => setMateri(v === "all" ? "" : v)}>
              <SelectTrigger id="f-materi">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-w-[calc(100vw-2rem)]">
                <SelectItem value="all">Semua materi</SelectItem>
                <SelectItem value="-">Tanpa materi terdaftar</SelectItem>
                {links.length > 0 && <SelectSeparator />}
                {links.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ApplyRow
              onApply={() => {
                close();
                nav({ materi });
              }}
            />
          </div>
        )}
      </FilterChip>

      <FilterChip label="Nominal" value={nominalValue} onClear={() => nav({ min: null, max: null })}>
        {(close) => (
          <div className="grid gap-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-xs font-medium" htmlFor="f-min">
                Minimal (Rp)
                <Input id="f-min" inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} />
              </label>
              <label className="grid gap-1 text-xs font-medium" htmlFor="f-max">
                Maksimal (Rp)
                <Input id="f-max" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} />
              </label>
            </div>
            <ApplyRow
              onApply={() => {
                close();
                nav({ min: min ? Number(min) : null, max: max ? Number(max) : null });
              }}
            />
          </div>
        )}
      </FilterChip>

      <SearchBox id="tx-search" label="Cari ID, referensi, atau materi" placeholder="ID, referensi, materi…" value={q.q} onSearch={(text) => nav({ q: text })} className="ml-auto" />
    </div>
  );
}
