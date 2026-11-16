/** @jsxImportSource react */

import { Loader2, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useAdminRefresh } from "./queries";
import { Badge } from "./Badge";
import { Button } from "@/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ui/components/dialog";
import { Input } from "@/ui/components/input";
import type { Voucher } from "@/features/infaqlink/vouchers";
import { adminApi } from "./api";
import { dateOnly, num } from "@/features/infaqlink/format";
import { Empty, Field, PageBody, PageHeader } from "./ui";

export function VouchersView({ vouchers }: { vouchers: Voucher[] }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function toggle(v: Voucher) {
    try {
      await adminApi(`/api/admin/voucher/${encodeURIComponent(v.code)}`, { method: "PATCH", body: { active: !v.active } });
      toast.success(v.active ? `Voucher ${v.code} dinonaktifkan.` : `Voucher ${v.code} aktif.`);
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    setBusy(true);
    try {
      const r = await adminApi<{ voucher: Voucher }>("/api/admin/voucher", {
        body: { code: f.code, label: f.label, maxUses: f.maxUses ? Number(f.maxUses) : null },
      });
      toast.success(`Voucher ${r.voucher.code} dibuat.`);
      setOpen(false);
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageBody>
      <PageHeader
        title="Voucher"
        description="Kode untuk membuka materi tanpa membayar. Transaksi voucher tercatat sebagai berhasil, tapi tidak dihitung di total infaq."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus /> Buat voucher
          </Button>
        }
      />
      {vouchers.length === 0 ? (
        <Empty title="Belum ada voucher">Buat voucher untuk orang yang perlu membuka materi tanpa membayar.</Empty>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {vouchers.map((v) => (
            <li key={v.code} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{v.code}</span>
                  {v.active ? <Badge variant="success">Aktif</Badge> : <Badge variant="muted">Nonaktif</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {v.label ? `${v.label} · ` : ""}dipakai {num(v.used)}
                  {v.max_uses != null ? ` dari ${num(v.max_uses)}` : " kali, tanpa batas"} · dibuat {dateOnly(v.created_at)}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => toggle(v)}>
                {v.active ? "Nonaktifkan" : "Aktifkan"}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={create} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Buat voucher</DialogTitle>
              <DialogDescription>Siapa pun yang memegang kodenya bisa membuka materi tanpa membayar.</DialogDescription>
            </DialogHeader>
            <Field label="Kode (opsional)" htmlFor="v-code" hint="Kosongkan agar dibuat otomatis.">
              <Input id="v-code" name="code" autoCapitalize="characters" spellCheck={false} placeholder="TIM-IT" />
            </Field>
            <Field label="Keterangan" htmlFor="v-label">
              <Input id="v-label" name="label" placeholder="Untuk tim IT" />
            </Field>
            <Field label="Batas pemakaian (opsional)" htmlFor="v-max" hint="Kosongkan untuk tanpa batas.">
              <Input id="v-max" name="maxUses" type="number" min={1} inputMode="numeric" />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                Batal
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="animate-spin" />}
                Buat voucher
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageBody>
  );
}
