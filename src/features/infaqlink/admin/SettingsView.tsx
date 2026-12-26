/** @jsxImportSource react */

import { AlertTriangle, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useAdminRefresh } from "./queries";
import { Badge } from "./Badge";
import { Button } from "@/ui/components/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/ui/components/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ui/components/dialog";
import { Input } from "@/ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ui/components/select";
import { Textarea } from "@/ui/components/textarea";
import type { DuitkuMode, DuitkuPublic, GateSettings } from "@/features/infaqlink/config";
import { adminApi } from "./api";
import { BrandForm } from "./BrandForm";
import { BrandNotice } from "./BrandNotice";
import type { AdminSettingsData } from "./ledger";
import { dateTime, rupiah } from "@/features/infaqlink/format";
import { Field, PageBody, PageHeader } from "./ui";

export function SettingsView({ gate, brand, todo, hosts, duitku, settingsKeyReady }: AdminSettingsData) {
  return (
    <PageBody>
      <PageHeader title="Pengaturan" description="Perubahan langsung berlaku di gate tanpa deploy ulang. Semua perubahan tercatat di audit log." />
      <div className="grid max-w-3xl gap-4">
        <BrandNotice todo={todo} />
        <BrandForm brand={brand} />
        <GateForm gate={gate} />
        <HostsForm hosts={hosts} />
        <DuitkuSection duitku={duitku} settingsKeyReady={settingsKeyReady} />
      </div>
    </PageBody>
  );
}

function GateForm({ gate }: { gate: GateSettings }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const [presets, setPresets] = useState(gate.presets.join(", "));
  const [min, setMin] = useState(String(gate.minAmount));
  const [qris, setQris] = useState(String(gate.qrisExpiryMinutes));
  const [pop, setPop] = useState(String(gate.popExpiryMinutes));
  const [busy, setBusy] = useState(false);

  const parsed = presets
    .split(/[,\s]+/)
    .map((s) => s.replace(/\D/g, ""))
    .filter(Boolean)
    .map(Number);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await adminApi("/api/admin/pengaturan/gate", {
        body: { presets: parsed, minAmount: Number(min), qrisExpiryMinutes: Number(qris), popExpiryMinutes: Number(pop) },
      });
      toast.success("Pengaturan nominal disimpan.");
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Nominal infaq</CardTitle>
      </CardHeader>
      <CardContent>
      <form onSubmit={submit} className="grid gap-4">
        <Field
          label="Pilihan nominal"
          htmlFor="g-presets"
          hint={parsed.length ? `Tampil di gate: ${parsed.map((p) => rupiah(p)).join(" · ")}` : "Pisahkan dengan koma, 1–6 nominal."}
        >
          <Input id="g-presets" value={presets} onChange={(e) => setPresets(e.target.value)} inputMode="numeric" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Infaq minimum (Rp)" htmlFor="g-min">
            <Input id="g-min" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required />
          </Field>
          <Field label="Masa berlaku QRIS (menit)" htmlFor="g-qris" hint="5–60 menit">
            <Input id="g-qris" type="number" min={5} max={60} value={qris} onChange={(e) => setQris(e.target.value)} required />
          </Field>
          <Field label="Masa berlaku POP (menit)" htmlFor="g-pop" hint="10–1440 menit">
            <Input id="g-pop" type="number" min={10} max={1440} value={pop} onChange={(e) => setPop(e.target.value)} required />
          </Field>
        </div>
        <div>
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            Simpan nominal
          </Button>
        </div>
      </form>
      </CardContent>
    </Card>
  );
}

function HostsForm({ hosts }: { hosts: string[] }) {
  const refresh = useAdminRefresh();
  const [text, setText] = useState(hosts.join("\n"));
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await adminApi<{ hosts: string[] }>("/api/admin/pengaturan/situs", { body: { hosts: text } });
      setText(r.hosts.join("\n"));
      toast.success("Daftar situs disimpan.");
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Situs lain yang diizinkan</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Hanya untuk tautan lama yang memakai <code className="rounded bg-muted px-1">?link=</code>. Alamat materi yang terdaftar dan situs di “Tautan tujuan bawaan” sudah diizinkan, jadi biasanya daftar ini boleh kosong. Alamat situs lain diabaikan, supaya orang tidak bisa memakai halaman infaq Anda untuk mengarahkan pembaca ke situs tipuan.
          </p>
          <Field label="Nama situs" htmlFor="h-hosts" hint="Satu situs per baris. Dengan atau tanpa www dianggap sama; subdomain lain ditulis sendiri. Isi hanya situs yang Anda percaya.">
            <Textarea id="h-hosts" value={text} onChange={(e) => setText(e.target.value)} rows={3} spellCheck={false} autoCapitalize="none" placeholder={"contoh.id\narsip.contoh.org"} className="font-mono" />
          </Field>
          <div>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              Simpan daftar situs
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

const SOURCE: Record<DuitkuPublic["source"], string> = {
  database: "Disimpan di database (terenkripsi)",
  env: "Dari konfigurasi Worker (env), belum disimpan di database",
  none: "Belum diatur",
};

function DuitkuSection({ duitku, settingsKeyReady }: { duitku: DuitkuPublic; settingsKeyReady: boolean }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const [merchantCode, setMerchantCode] = useState(duitku.merchantCode);
  const [mode, setMode] = useState<DuitkuMode>(duitku.mode);
  const [paymentMethod, setPaymentMethod] = useState(duitku.paymentMethod || "SP");
  const [apiKey, setApiKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState<"ok" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const input = { merchantCode, mode, paymentMethod, apiKey };

  async function test() {
    setTesting(true);
    setTested(null);
    try {
      await adminApi("/api/admin/pengaturan/duitku-test", { body: input });
      setTested("ok");
      toast.success("Koneksi ke Duitku berhasil.");
    } catch (e) {
      toast.error(`Uji koneksi gagal: ${(e as Error).message}`);
    } finally {
      setTesting(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await adminApi("/api/admin/pengaturan/duitku", { body: { ...input, password } });
      toast.success(apiKey ? "Kredensial disimpan. API key lama masih diterima untuk callback selama 24 jam." : "Kredensial disimpan.");
      setConfirmOpen(false);
      setPassword("");
      setApiKey("");
      setTested(null);
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Duitku</CardTitle>
        <CardAction>{duitku.configured ? <Badge variant="success">Terhubung</Badge> : <Badge variant="destructive">Belum diatur</Badge>}</CardAction>
      </CardHeader>
      <CardContent className="grid gap-3">
      {!settingsKeyReady && (
        <p role="alert" className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <b>SETTINGS_KEY belum dipasang di Worker.</b> Kredensial tidak bisa disimpan sampai pengembang menjalankan{" "}
            <code className="rounded bg-amber-100 px-1">wrangler secret put SETTINGS_KEY</code>.
          </span>
        </p>
      )}

      <dl className="grid grid-cols-[130px_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-md bg-muted/60 p-3 text-sm">
        <dt className="text-muted-foreground">Merchant code</dt>
        <dd className="font-mono">{duitku.merchantCode || "—"}</dd>
        <dt className="text-muted-foreground">Mode</dt>
        <dd>{duitku.mode === "sandbox" ? "Sandbox (uji)" : "Produksi"}</dd>
        <dt className="text-muted-foreground">Metode QRIS</dt>
        <dd className="font-mono">{duitku.paymentMethod || "—"}</dd>
        <dt className="text-muted-foreground">API key</dt>
        <dd className="font-mono">{duitku.apiKeyLast4 ? `••••••••${duitku.apiKeyLast4}` : "—"}</dd>
        <dt className="text-muted-foreground">Sumber</dt>
        <dd>{SOURCE[duitku.source]}</dd>
        {duitku.updatedAt && (
          <>
            <dt className="text-muted-foreground">Diubah</dt>
            <dd>{dateTime(duitku.updatedAt)}</dd>
          </>
        )}
      </dl>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setConfirmOpen(true);
        }}
        className="grid gap-4"
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Merchant code" htmlFor="d-merchant">
            <Input id="d-merchant" value={merchantCode} onChange={(e) => (setMerchantCode(e.target.value.trim()), setTested(null))} required spellCheck={false} autoComplete="off" />
          </Field>
          <Field label="Mode" htmlFor="d-mode">
            <Select value={mode} onValueChange={(v) => (setMode(v as DuitkuMode), setTested(null))}>
              <SelectTrigger id="d-mode" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="production">Produksi</SelectItem>
                <SelectItem value="sandbox">Sandbox (uji)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Kode metode QRIS" htmlFor="d-method" hint="Biasanya SP.">
            <Input id="d-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value.toUpperCase())} required spellCheck={false} />
          </Field>
        </div>
        <Field
          label="API key baru"
          htmlFor="d-key"
          hint={duitku.configured ? "Kosongkan untuk tetap memakai key yang tersimpan. Key tidak pernah ditampilkan lagi setelah disimpan." : "Salin dari dashboard Duitku → Proyek."}
        >
          <Input
            id="d-key"
            type="password"
            value={apiKey}
            onChange={(e) => (setApiKey(e.target.value.trim()), setTested(null))}
            autoComplete="off"
            spellCheck={false}
            placeholder={duitku.apiKeyLast4 ? `Saat ini ••••${duitku.apiKeyLast4}` : ""}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={test} disabled={testing || !merchantCode}>
            {testing ? <Loader2 className="animate-spin" /> : tested === "ok" ? <CheckCircle2 className="text-success" /> : null}
            Uji koneksi
          </Button>
          <Button type="submit" disabled={!settingsKeyReady || !merchantCode}>
            <KeyRound /> Simpan kredensial
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Saat disimpan, kredensial diuji ke Duitku terlebih dahulu. Kalau uji gagal, tidak ada yang berubah. Setelah API key diganti, key lama tetap
          diterima untuk callback selama 24 jam.
        </p>
      </form>

      <Dialog open={confirmOpen} onOpenChange={(o) => !saving && setConfirmOpen(o)}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={save} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Konfirmasi password</DialogTitle>
              <DialogDescription>Kredensial pembayaran adalah data sensitif. Masukkan password Anda untuk menyimpan.</DialogDescription>
            </DialogHeader>
            <Field label="Password Anda" htmlFor="d-confirm">
              <Input id="d-confirm" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" autoFocus />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setConfirmOpen(false)} disabled={saving}>
                Batal
              </Button>
              <Button type="submit" disabled={saving || !password}>
                {saving && <Loader2 className="animate-spin" />}
                Uji dan simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      </CardContent>
    </Card>
  );
}
