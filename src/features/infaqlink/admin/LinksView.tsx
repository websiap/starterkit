/** @jsxImportSource react */

import { Archive, ArchiveRestore, Check, Copy, Download, Loader2, Pencil, Plus, QrCode } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useAdminRefresh } from "./queries";
import { Button } from "@/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/ui/components/dialog";
import { Input } from "@/ui/components/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ui/components/table";
import { downloadQrPng, qrSvgDataUrl } from "@/features/infaqlink/site/lib/qr";
import type { AdminLinkItem, LinkSort } from "@/features/infaqlink/links";
import { adminApi } from "./api";
import { PAGE_SIZE } from "@/features/infaqlink/filters";
import { dateOnly, num, pct, rupiah } from "@/features/infaqlink/format";
import { ListTabs, SearchBox, SortableHead, TableFrame, TablePager } from "./DataTable";
import { Empty, Field, PageBody } from "./ui";

export interface LinksQuery {
  tab: "aktif" | "arsip";
  q: string;
  urut: LinkSort;
  arah: "asc" | "desc";
  hal: number;
}


export function linksQueryString(q: LinksQuery) {
  const p = new URLSearchParams();
  if (q.tab === "arsip") p.set("tab", "arsip");
  if (q.q) p.set("q", q.q);
  if (q.urut !== "paid_sum") p.set("urut", q.urut);
  if (q.arah !== "desc") p.set("arah", q.arah);
  if (q.hal > 1) p.set("hal", String(q.hal));
  const s = p.toString();
  return s ? `?${s}` : "";
}

type Editing = { mode: "new" } | { mode: "edit"; link: AdminLinkItem } | null;

export function LinksView({ q, data, total, counts }: { q: LinksQuery; data: AdminLinkItem[]; total: number; counts: { aktif: number; arsip: number } }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const nav = (next: Partial<LinksQuery>) => navigate(`/admin/materi${linksQueryString({ ...q, hal: 1, ...next })}`);
  const [editing, setEditing] = useState<Editing>(null);
  const [qrFor, setQrFor] = useState<AdminLinkItem | null>(null);

  const sortBy = (urut: LinkSort) => nav({ urut, arah: q.urut === urut && q.arah === "desc" ? "asc" : "desc" });

  async function toggleActive(l: AdminLinkItem) {
    try {
      await adminApi(`/api/admin/materi/${encodeURIComponent(l.id)}`, { method: "PATCH", body: { active: !l.active } });
      toast.success(l.active ? "Materi diarsipkan. Pembaca tidak bisa lagi membuka short link-nya atau berinfaq lewat materi ini." : "Materi aktif lagi.");
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <PageBody>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight md:text-2xl">Materi &amp; link</h1>
          <p className="mt-1 text-sm text-muted-foreground">Infaq per materi tidak termasuk voucher. Kunjungan gate dihitung sejak versi baru dirilis.</p>
        </div>
        <Button onClick={() => setEditing({ mode: "new" })}>
          <Plus /> Tambah materi
        </Button>
      </div>

      <ListTabs
        label="Status materi"
        tabs={[
          { value: "aktif", label: "Aktif", count: counts.aktif },
          { value: "arsip", label: "Diarsipkan", count: counts.arsip },
        ]}
        value={q.tab}
        onChange={(tab) => nav({ tab })}
      >
        <SearchBox id="link-search" label="Cari judul, ID, atau URL" placeholder="Judul, ID, atau URL…" value={q.q} onSearch={(text) => nav({ q: text })} />
      </ListTabs>

      {data.length === 0 ? (
        <Empty title={q.q ? "Tidak ada materi yang cocok" : q.tab === "arsip" ? "Belum ada materi diarsipkan" : "Belum ada materi"}>
          {q.tab === "aktif" && !q.q && "Tambahkan materi agar punya short link /l/… dan hasil infaqnya tercatat."}
        </Empty>
      ) : (
        <>
          <TableFrame className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <Th label="Judul" sort="title" q={q} onSort={sortBy} />
                  <TableHead>Short link</TableHead>
                  <TableHead className="text-right">Berhasil</TableHead>
                  <Th label="Total infaq" sort="paid_sum" q={q} onSort={sortBy} align="right" />
                  <Th label="Kunjungan" sort="views" q={q} onSort={sortBy} align="right" />
                  <TableHead className="text-right">Konversi</TableHead>
                  <Th label="Dibuat" sort="created_at" q={q} onSort={sortBy} />
                  <TableHead>
                    <span className="sr-only">Aksi</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((l) => (
                  <TableRow key={l.id} className="hover:bg-secondary/40">
                    <TableCell className="max-w-80">
                      <p className="truncate font-semibold" title={l.title}>
                        {l.title}
                      </p>
                      <a href={l.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-muted-foreground hover:text-primary hover:underline" title={l.url}>
                        {l.url.replace(/^https?:\/\//, "")}
                      </a>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-primary">/l/{l.id}</TableCell>
                    <TableCell className="text-right">{num(l.paid_count)}</TableCell>
                    <TableCell className="text-right font-semibold">{rupiah(l.paid_sum)}</TableCell>
                    <TableCell className="text-right">{l.views ? num(l.views) : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-right">{l.conversion == null ? <span className="text-muted-foreground">—</span> : pct(l.conversion)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{dateOnly(l.created_at)}</TableCell>
                    <TableCell className="px-2 py-1.5">
                      <RowActions link={l} onEdit={() => setEditing({ mode: "edit", link: l })} onQr={() => setQrFor(l)} onToggle={() => toggleActive(l)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>

          <ul className="grid gap-2 md:hidden">
            {data.map((l) => (
              <li key={l.id} className="grid gap-1.5 rounded-lg border bg-card p-3">
                <p className="font-semibold">{l.title}</p>
                <p className="text-sm tabular-nums">
                  <span className="font-semibold">{rupiah(l.paid_sum)}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {num(l.paid_count)} infaq{l.views ? ` · ${num(l.views)} kunjungan` : ""}
                  </span>
                </p>
                <p className="font-mono text-xs text-primary">/l/{l.id}</p>
                <RowActions link={l} onEdit={() => setEditing({ mode: "edit", link: l })} onQr={() => setQrFor(l)} onToggle={() => toggleActive(l)} />
              </li>
            ))}
          </ul>

          <TablePager page={q.hal} total={total} pageSize={PAGE_SIZE} path="/admin/materi" query={linksQueryString(q)} />
        </>
      )}

      <LinkDialog editing={editing} onClose={() => setEditing(null)} />
      <QrDialog link={qrFor} onClose={() => setQrFor(null)} />
    </PageBody>
  );
}

function Th({ label, sort, q, onSort, align }: { label: string; sort: LinkSort; q: LinksQuery; onSort: (s: LinkSort) => void; align?: "right" }) {
  return <SortableHead label={label} active={q.urut === sort} dir={q.arah} onSort={() => onSort(sort)} {...(align ? { align } : {})} />;
}

function shortUrl(id: string) {
  return `${window.location.origin}/l/${id}`;
}

function RowActions({ link, onEdit, onQr, onToggle }: { link: AdminLinkItem; onEdit: () => void; onQr: () => void; onToggle: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex justify-end gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Salin short link ${link.title}`}
        title="Salin short link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(shortUrl(link.id));
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            toast.error("Gagal menyalin. Salin manual: " + shortUrl(link.id));
          }
        }}
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Kode QR ${link.title}`} title="Kode QR" onClick={onQr}>
        <QrCode />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Ubah ${link.title}`} title="Ubah" onClick={onEdit}>
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={link.active ? `Arsipkan ${link.title}` : `Aktifkan ${link.title}`}
        title={link.active ? "Arsipkan" : "Aktifkan lagi"}
        onClick={onToggle}
      >
        {link.active ? <Archive /> : <ArchiveRestore />}
      </Button>
    </div>
  );
}

function LinkDialog({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const navigate = useNavigate();
  const refresh = useAdminRefresh();
  const [busy, setBusy] = useState(false);
  const link = editing?.mode === "edit" ? editing.link : null;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    setBusy(true);
    try {
      if (link) {
        await adminApi(`/api/admin/materi/${encodeURIComponent(link.id)}`, { method: "PATCH", body: { title: f.title, url: f.url } });
        toast.success("Materi disimpan.");
      } else {
        const r = await adminApi<{ link: { id: string } }>("/api/admin/materi", { body: { id: f.id, title: f.title, url: f.url } });
        toast.success(`Materi ditambahkan: /l/${r.link.id}`);
      }
      onClose();
      await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={editing !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form key={link?.id ?? "new"} onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{link ? "Ubah materi" : "Tambah materi"}</DialogTitle>
            <DialogDescription>Pembaca yang membuka short link melihat gate infaq, lalu diarahkan ke URL tujuan.</DialogDescription>
          </DialogHeader>
          <Field label="Judul" htmlFor="link-title">
            <Input id="link-title" name="title" required defaultValue={link?.title ?? ""} placeholder="Materi Khutbah Jumat: …" />
          </Field>
          <Field label="URL tujuan" htmlFor="link-url" hint="Alamat materi, misalnya file PDF di situs Anda atau Google Drive.">
            <Input id="link-url" name="url" type="url" required defaultValue={link?.url ?? ""} placeholder="https://…" />
          </Field>
          {!link && (
            <Field label="ID short link (opsional)" htmlFor="link-id" hint="Kosongkan agar dibuat otomatis. Huruf, angka, dan minus.">
              <Input id="link-id" name="id" autoCapitalize="characters" spellCheck={false} placeholder="KHUTBAH-JUMAT-1" />
            </Field>
          )}
          {link && <p className="text-sm text-muted-foreground">Short link: <span className="font-mono text-primary">/l/{link.id}</span> (tidak bisa diubah)</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Batal
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {link ? "Simpan" : "Tambah materi"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function QrDialog({ link, onClose }: { link: AdminLinkItem | null; onClose: () => void }) {
  const url = link ? shortUrl(link.id) : "";
  return (
    <Dialog open={link !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Kode QR</DialogTitle>
          <DialogDescription className="break-words">{link?.title}</DialogDescription>
        </DialogHeader>
        {link && (
          <div className="grid justify-items-center gap-3">
            <img src={qrSvgDataUrl(url)} alt={`Kode QR untuk ${url}`} width={240} height={240} className="rounded-md border" />
            <p className="font-mono text-xs break-all text-muted-foreground">{url}</p>
            <Button onClick={() => downloadQrPng(url, `qr-${link.id}.png`)}>
              <Download /> Unduh PNG
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
