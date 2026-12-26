/** @jsxImportSource react */

import { ImageUp, Loader2, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useAdminRefresh } from "./queries";
import { Button } from "@/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/ui/components/card";
import { Input } from "@/ui/components/input";
import { DEFAULT_CTA_HEX, DEFAULT_PRIMARY_HEX, type ResolvedBrand } from "@/features/infaqlink/brand";
import { adminApi } from "./api";
import { Field } from "./ui";

const LOGO_MAX_PX = 256;

/** Susutkan gambar ke PNG maksimal 256 px, supaya ringan di database dan di gate. */
async function toPngDataUrl(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(LOGO_MAX_PX / bmp.width, LOGO_MAX_PX / bmp.height, 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL("image/png");
}

const TEXTAREA =
  "flex w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

function ColorField({ id, label, value, def, onChange }: { id: string; label: string; value: string; def: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} htmlFor={id} hint={value.toLowerCase() === def ? "Warna bawaan." : "Warna kustom."}>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-12 shrink-0 cursor-pointer rounded-md border bg-transparent p-1"
        />
        <Input value={value} onChange={(e) => onChange(e.target.value)} maxLength={7} className="font-mono" aria-label={`${label} (kode hex)`} />
        <Button type="button" variant="ghost" size="icon" onClick={() => onChange(def)} title="Kembalikan warna bawaan" aria-label={`Kembalikan ${label} ke bawaan`}>
          <RotateCcw />
        </Button>
      </div>
    </Field>
  );
}

export function BrandForm({ brand }: { brand: ResolvedBrand }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const [v, setV] = useState({
    nameMain: brand.nameMain,
    nameAccent: brand.nameAccent,
    tagline: brand.tagline,
    productName: brand.productName,
    headline: brand.headline,
    description: brand.description,
    cause: brand.cause,
    homeUrl: brand.homeUrl,
    donorEmail: brand.donorEmail,
  });
  const [primary, setPrimary] = useState(brand.primary ?? DEFAULT_PRIMARY_HEX);
  const [cta, setCta] = useState(brand.cta ?? DEFAULT_CTA_HEX);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await adminApi("/api/admin/pengaturan/brand", { body: { ...v, primary, cta } });
      toast.success("Brand disimpan.");
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(f: File | undefined) {
    if (!f) return;
    setLogoBusy(true);
    try {
      await adminApi("/api/admin/pengaturan/logo", { body: { dataUrl: await toPngDataUrl(f) } });
      toast.success("Logo diganti.");
      await refresh();
    } catch (err) {
      toast.error((err as Error).message || "Gambar tidak bisa dibaca.");
    } finally {
      setLogoBusy(false);
      if (file.current) file.current.value = "";
    }
  }

  async function resetLogo() {
    setLogoBusy(true);
    try {
      await adminApi("/api/admin/pengaturan/logo", { body: { dataUrl: null } });
      toast.success("Logo dikembalikan ke bawaan.");
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Brand</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="flex flex-wrap items-center gap-4">
          <img src={brand.logoUrl} alt="Logo saat ini" width={56} height={56} className="rounded-md border bg-card object-contain" />
          <div className="grid gap-1.5">
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={logoBusy} onClick={() => file.current?.click()}>
                {logoBusy ? <Loader2 className="animate-spin" /> : <ImageUp />}
                Ganti logo
              </Button>
              {brand.logoVersion && (
                <Button type="button" variant="ghost" size="sm" disabled={logoBusy} onClick={resetLogo}>
                  Kembali ke bawaan
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">PNG, JPG, atau WebP. Otomatis disusutkan ke maksimal 256 px. Dipakai juga sebagai ikon tab.</p>
          </div>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => uploadLogo(e.target.files?.[0])} />
        </div>

        <form onSubmit={save} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Nama" htmlFor="b-main" hint="Bagian berwarna utama.">
              <Input id="b-main" value={v.nameMain} onChange={set("nameMain")} maxLength={30} required />
            </Field>
            <Field label="Akhiran nama" htmlFor="b-accent" hint="Opsional, warna teks biasa.">
              <Input id="b-accent" value={v.nameAccent} onChange={set("nameAccent")} maxLength={15} />
            </Field>
            <Field label="Tagline" htmlFor="b-tag" hint="Opsional, di bawah nama.">
              <Input id="b-tag" value={v.tagline} onChange={set("tagline")} maxLength={60} />
            </Field>
          </div>
          <p className="-mt-2 text-sm text-muted-foreground">
            Tampil sebagai <span className="font-bold" style={{ color: primary }}>{v.nameMain || "…"}</span>
            <span className="font-bold">{v.nameAccent}</span>
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <ColorField id="b-primary" label="Warna utama" value={primary} def={DEFAULT_PRIMARY_HEX} onChange={setPrimary} />
            <ColorField id="b-cta" label="Warna tombol utama" value={cta} def={DEFAULT_CTA_HEX} onChange={setCta} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nama produk" htmlFor="b-product" hint="Di judul tab, mis. “Status pembayaran · Nama produk”.">
              <Input id="b-product" value={v.productName} onChange={set("productName")} maxLength={40} required />
            </Field>
            <Field label="Tujuan donasi" htmlFor="b-cause" hint="Masuk kalimat “Dukung … , lanjut ke konten”.">
              <Input id="b-cause" value={v.cause} onChange={set("cause")} maxLength={40} required />
            </Field>
          </div>
          <Field label="Judul beranda" htmlFor="b-headline" hint="Judul tab beranda: “Nama produk - Judul beranda”.">
            <Input id="b-headline" value={v.headline} onChange={set("headline")} maxLength={100} required />
          </Field>
          <Field label="Deskripsi" htmlFor="b-desc" hint="Untuk mesin pencari dan pratinjau saat dibagikan.">
            <textarea id="b-desc" value={v.description} onChange={set("description")} maxLength={300} rows={3} required className={TEXTAREA} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tautan tujuan bawaan" htmlFor="b-home" hint="Dibuka setelah pembaca berinfaq atau melewatinya, kalau tautannya tidak menuju materi. Kosong: daftar materi di situs ini.">
              <Input id="b-home" type="url" value={v.homeUrl} onChange={set("homeUrl")} maxLength={200} placeholder="https://www.contoh.id" />
            </Field>
            <Field label="Email untuk Duitku" htmlFor="b-email" hint="Isi email milik Anda. Dikirim ke Duitku untuk cara bayar selain QRIS; tanpa ini cara bayar itu tidak bisa dipakai.">
              <Input id="b-email" type="email" value={v.donorEmail} onChange={set("donorEmail")} maxLength={100} />
            </Field>
          </div>

          <div>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              Simpan brand
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
