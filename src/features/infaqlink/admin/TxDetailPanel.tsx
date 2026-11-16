/** @jsxImportSource react */

import { ArrowLeft, Loader2, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAdminRefresh } from "./queries";
import { toast } from "sonner";
import { Button } from "@/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ui/components/dialog";
import { cn } from "@/ui/utils";
import { adminApi } from "./api";
import { dateTime, FLOW_LABEL, rupiah, SOURCE_LABEL, STATUS_LABEL } from "@/features/infaqlink/format";
import type { TxDetailData } from "./ledger";
import { StatusBadge } from "./ui";

/** Right-hand panel on desktop; a full screen sheet on phones and tablets. */
export function TxDetailPanel({ tx, onClose }: { tx: TxDetailData; onClose: () => void }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const [busy, setBusy] = useState<"recheck" | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  async function recheck() {
    setBusy("recheck");
    try {
      const r = await adminApi<{ duitku: string; status: string }>(`/api/admin/transaksi/${encodeURIComponent(tx.id)}`, { body: { action: "recheck" } });
      toast.success(`Duitku: ${r.duitku || "OK"}. Status sekarang ${STATUS_LABEL[r.status] ?? r.status}.`);
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const location = [tx.city, tx.region, tx.country].filter(Boolean).join(", ");

  return (
    <aside
      aria-label={`Detail transaksi ${tx.id}`}
      className="fixed inset-0 z-50 overflow-y-auto bg-card lg:sticky lg:top-12 lg:z-auto lg:h-[calc(100svh-3rem)] lg:border-l"
    >
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-card px-4 py-2 lg:hidden">
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Kembali ke daftar">
          <ArrowLeft />
        </Button>
        <span className="font-semibold">Detail transaksi</span>
      </div>

      <div className="grid gap-4 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-2xl font-extrabold tracking-tight tabular-nums">{rupiah(tx.amount)}</p>
            <p className="truncate font-mono text-xs text-muted-foreground" title={tx.id}>
              {tx.id}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <StatusBadge status={tx.status} />
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Tutup detail" className="max-lg:hidden">
              <X />
            </Button>
          </div>
        </div>

        <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Materi</dt>
          <dd className="font-medium break-words">
            {tx.link_title ?? (tx.target_url ? <a href={tx.target_url} target="_blank" rel="noreferrer" className="text-primary hover:underline break-all">{tx.target_url}</a> : "Tanpa materi")}
          </dd>
          <dt className="text-muted-foreground">Metode</dt>
          <dd className="font-medium">
            {FLOW_LABEL[tx.flow]}
            {tx.payment_code && ` · kode ${tx.payment_code}`}
            {tx.voucher_code && ` · ${tx.voucher_code}`}
          </dd>
          <dt className="text-muted-foreground">Referensi</dt>
          <dd className="font-mono text-xs break-all">{tx.reference || "—"}</dd>
          <dt className="text-muted-foreground">Dibuat</dt>
          <dd>{dateTime(tx.created_at)}</dd>
          <dt className="text-muted-foreground">Berlaku s.d.</dt>
          <dd>{dateTime(tx.expires_at)}</dd>
          {tx.paid_at && (
            <>
              <dt className="text-muted-foreground">Dibayar</dt>
              <dd>{dateTime(tx.paid_at)}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Lokasi</dt>
          <dd>{location || "—"}</dd>
        </dl>

        <section className="grid gap-2">
          <h3 className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Riwayat status</h3>
          <ol className="ml-1.5 grid border-l-2">
            {tx.events.map((e) => {
              const changed = e.status_to && e.status_from !== e.status_to;
              return (
                <li key={e.id} className="relative pb-3 pl-4 last:pb-0">
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-1 -left-[7px] size-3 rounded-full border-2 bg-card",
                      e.status_to === "paid" && changed ? "border-success bg-success" : changed ? "border-primary" : "border-border-strong"
                    )}
                  />
                  <p className="text-sm font-semibold">
                    {changed ? STATUS_LABEL[e.status_to!] ?? e.status_to : SOURCE_LABEL[e.source] ?? e.source}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {dateTime(e.at)} · {SOURCE_LABEL[e.source] ?? e.source}
                    {e.note && ` · ${e.note}`}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>

        {tx.flow !== "voucher" && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={recheck} disabled={busy !== null}>
              {busy === "recheck" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Cek ulang ke Duitku
            </Button>
            {tx.status !== "cancelled" && tx.status !== "paid" && (
              <Button variant="outline" onClick={() => setCancelOpen(true)}>
                Batalkan dengan alasan…
              </Button>
            )}
          </div>
        )}
        {tx.status === "paid" && tx.flow !== "voucher" && (
          <p className="text-xs text-muted-foreground">
            Transaksi yang sudah dibayar tidak bisa dibatalkan dari sini. Kalau perlu pengembalian dana, lakukan di dashboard Duitku.
          </p>
        )}
        {tx.flow === "voucher" && tx.status !== "cancelled" && (
          <Button variant="outline" className="justify-self-start" onClick={() => setCancelOpen(true)}>
            Batalkan dengan alasan…
          </Button>
        )}
      </div>

      <CancelDialog txId={tx.id} open={cancelOpen} onOpenChange={setCancelOpen} />
    </aside>
  );
}

function CancelDialog({ txId, open, onOpenChange }: { txId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await adminApi(`/api/admin/transaksi/${encodeURIComponent(txId)}`, { body: { action: "cancel", reason } });
      toast.success("Transaksi dibatalkan.");
      onOpenChange(false);
      setReason("");
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Batalkan transaksi</DialogTitle>
            <DialogDescription>Transaksi tidak dihapus. Statusnya menjadi Dibatalkan dan alasan Anda tercatat di riwayat serta audit log.</DialogDescription>
          </DialogHeader>
          <label htmlFor="cancel-reason" className="grid gap-1.5 text-sm font-medium">
            Alasan
            <textarea
              id="cancel-reason"
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-none md:text-sm"
              placeholder="Misalnya: transaksi uji coba oleh tim"
            />
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Tidak jadi
            </Button>
            <Button type="submit" variant="destructive" disabled={busy || !reason.trim()}>
              {busy && <Loader2 className="animate-spin" />}
              Batalkan transaksi
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
