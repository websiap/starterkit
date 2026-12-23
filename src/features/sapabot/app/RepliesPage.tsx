/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, MessageSquareReply, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Switch } from '@/ui/components/switch'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import type { AutoKind, AutoReplyItem } from '../auto/contract'
import { KIND_LABELS, ReplyForm, Warning } from './ReplyForm'
import { ReplyPreview } from './ReplyPreview'

const API = '/api/sapabot/auto-replies'

export default function RepliesPage() {
  const { data, error } = useQuery({ queryKey: [API], queryFn: () => request<{ items: AutoReplyItem[]; exampleFor: string | null }>(API) })
  const [form, setForm] = useState<{ kind: AutoKind; item: AutoReplyItem | null } | null>(null)
  const [deleting, setDeleting] = useState<AutoReplyItem | null>(null)
  const [busy, setBusy] = useState(false)
  const items = data?.items ?? []

  /** A change from the list, which loads again by itself. */
  async function change(path: string, method: string, body: unknown, done?: string) {
    setBusy(true)
    try { await request(`${API}/${path}`, method, body); if (done) toast.success(done) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan. Coba lagi.') }
    finally { setBusy(false) }
  }

  const add = (kind: AutoKind) => setForm({ kind, item: null })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Balasan Otomatis"
        description="Pesan tetap dan menu yang dikirim tanpa AI. Dicek dari atas ke bawah, dan hanya yang pertama cocok yang dikirim."
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button><Plus />Tambah</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => add('reply')}>Balasan</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => add('menu')}>Menu</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {error ? (
          <EmptyState icon={MessageSquareReply} title="Daftar gagal dimuat" description={error.message} />
        ) : !data ? (
          <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Memuat balasan…</div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={MessageSquareReply}
            title="Belum ada balasan otomatis"
            description="Jawab pertanyaan yang sering datang, atau sapa pelanggan baru dengan menu."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" className="h-auto min-h-8 max-w-full shrink whitespace-normal" disabled={busy}
                  onClick={() => void change('examples', 'POST', {}, 'Contoh ditambahkan, semuanya nonaktif. Lengkapi teksnya, lalu aktifkan.')}>
                  Pakai contoh untuk {data.exampleFor}
                </Button>
                <Button size="sm" variant="outline" onClick={() => add('reply')}><Plus />Tambah balasan</Button>
                <Button size="sm" variant="outline" onClick={() => add('menu')}><Plus />Tambah menu</Button>
              </div>
            }
          />
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {items.map((item, index) => (
              <li key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setForm({ kind: item.kind, item })} className="min-w-0 text-left font-medium break-words hover:underline">{item.name}</button>
                    <Badge variant="secondary">{KIND_LABELS[item.kind]}</Badge>
                    {item.isWelcome && <Badge>Sapaan pertama</Badge>}
                  </div>
                  <p className="line-clamp-2 text-sm break-words text-muted-foreground">{item.body}</p>
                  {item.options.length > 0 && (
                    <p className="text-xs break-words text-muted-foreground">Pilihan: {item.options.map(o => `${o.label} (${o.hits}×)`).join(', ')}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {item.keywords.map(keyword => <Badge key={keyword} variant="outline" className="max-w-full"><span className="truncate">{keyword}</span></Badge>)}
                    {item.keywords.length === 0 && !item.isWelcome && <span>Hanya dari menu</span>}
                    <span>Dipakai {item.hits.toLocaleString('id-ID')}×</span>
                  </div>
                  {item.warnings.map(warning => <Warning key={warning}>{warning}</Warning>)}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Switch
                    checked={item.enabled} disabled={busy} aria-label={`Aktifkan ${item.name}`} className="mr-2"
                    onCheckedChange={enabled => void change(String(item.id), 'PATCH', { enabled })}
                  />
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Naikkan ${item.name}`} disabled={busy || index === 0}
                    onClick={() => void change(`${item.id}/move`, 'POST', { direction: 'up' })}><ArrowUp /></Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Turunkan ${item.name}`} disabled={busy || index === items.length - 1}
                    onClick={() => void change(`${item.id}/move`, 'POST', { direction: 'down' })}><ArrowDown /></Button>
                  <RowActions
                    label={`Aksi untuk ${item.name}`}
                    actions={[{ label: 'Edit', icon: Pencil, onSelect: () => setForm({ kind: item.kind, item }) }]}
                    danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(item) }]}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
        <ReplyPreview />
      </div>

      {form && <ReplyForm key={form.item?.id ?? form.kind} {...form} items={items} onClose={() => setForm(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={open => { if (!open) setDeleting(null) }}
        title={`Hapus "${deleting?.name}"?`}
        description="Pesan yang sudah terkirim tetap ada di Kotak Masuk. Tombol lama yang membukanya tidak berfungsi lagi."
        confirmLabel="Hapus"
        destructive
        onConfirm={() => request(`${API}/${deleting!.id}`, 'DELETE')}
      />
    </div>
  )
}
