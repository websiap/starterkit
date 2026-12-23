/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import type { Site } from '@/features/sites/contract'
import { selectClass } from '@/features/sites/app/format'
import {
  POST_LIMITS, POST_MESSAGES, POST_STATUSES, POST_TYPES, SETTABLE, wallTime,
  type Post, type PostEdit, type PostList, type PostTerm, type SettableStatus,
} from '@/features/siteposts/contract'
import { LOCALE } from '@/locale'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { CategoryPicker } from './CategoryPicker'

/** What publishing sets off on the site, said before it happens. */
export const PUBLISH_WARNING = 'Langsung tampil untuk pengunjung. Plugin di situs bisa mengirim email ke pelanggan atau membagikannya ke media sosial.'

const toggled = (list: PostTerm[], term: PostTerm, on: boolean) => on ? [...list, term] : list.filter(other => other.id !== term.id)
const sameTerms = (a: PostTerm[], b: PostTerm[]) => a.length === b.length && a.every(term => b.some(other => other.id === term.id))

/**
 * Title, slug, categories, and status of one post. Sends only what changed; what visitors notice has to be ticked first. Not a
 * FormDialog: this form is taller than a small phone, and that dialog does not scroll.
 */
export function EditPostDialog({ site, post, onSave, onClose }: { site: Site; post: Post; onSave: (edit: PostEdit) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState(post.title)
  const [slug, setSlug] = useState(post.slug)
  const [categories, setCategories] = useState(post.categories)
  const [status, setStatus] = useState(post.status)
  const [agreed, setAgreed] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const what = POST_TYPES[post.type].toLowerCase()
  const live = post.status === 'publish' || post.status === 'private'

  const edit: PostEdit = {}
  if (title.trim() !== post.title) edit.title = title.trim()
  if (slug.trim() !== post.slug) edit.slug = slug.trim()
  if (post.type === 'post' && !sameTerms(categories, post.categories)) edit.categories = categories.map(term => term.id)
  if (status !== post.status) edit.status = status as SettableStatus

  const warnings = [
    edit.status === 'publish' && PUBLISH_WARNING,
    live && edit.slug !== undefined && (post.type === 'post' ? 'Alamat pos berubah. WordPress mengalihkan alamat lama ke yang baru.' : 'Alamat halaman berubah. Alamat lama halaman ini tidak dialihkan.'),
    edit.status === 'private' && post.password && `Kata sandi ${what} ini dihapus: WordPress tidak memakai kata sandi pada ${what} privat.`,
    post.status === 'publish' && edit.status && `Pengunjung tidak bisa lagi membuka ${what} ini.`,
  ].filter((line): line is string => !!line)
  const asked = warnings.join('\n')
  const problem = !title.trim() ? POST_MESSAGES.badTitle : edit.slug === '' ? POST_MESSAGES.badSlug : edit.categories?.length === 0 ? POST_MESSAGES.noCategories : ''

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await onSave(edit) } catch (error) { setError(error instanceof Error ? error.message : 'Gagal. Coba lagi.'); setBusy(false) }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}><DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto"><form onSubmit={save} className="grid min-w-0 gap-4">
    <DialogHeader>
      <DialogTitle>Ubah {what}</DialogTitle>
      <DialogDescription>Isi {what} tidak diubah di sini. Untuk mengubahnya, pakai Edit di WordPress.</DialogDescription>
    </DialogHeader>
    <div className="grid gap-2">
      <Label htmlFor="post-title">Judul</Label>
      <Input id="post-title" value={title} maxLength={POST_LIMITS.title} autoComplete="off" onChange={(event) => setTitle(event.target.value)} />
    </div>
    <div className="grid gap-2">
      <Label htmlFor="post-slug">Slug</Label>
      <Input id="post-slug" value={slug} maxLength={POST_LIMITS.slug} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => setSlug(event.target.value)} />
      <p className="text-xs text-muted-foreground">{live || post.status === 'future' ? 'Bagian akhir alamat di situs. Slug yang sudah dipakai diberi angka oleh WordPress.' : 'Bagian akhir alamat di situs. Slug draf baru dipastikan saat diterbitkan.'}</p>
    </div>
    {post.type === 'post' && <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">Kategori</legend>
      <CategoryPicker siteId={site.id} chosen={categories} onToggle={(term, on) => setCategories(toggled(categories, term, on))} />
    </fieldset>}
    <div className="grid gap-2">
      <Label htmlFor="post-status">Status</Label>
      <select id="post-status" className={`${selectClass} w-full`} value={status} onChange={(event) => setStatus(event.target.value as Post['status'])}>
        {post.status === 'future' && <option value="future">{POST_STATUSES.future}</option>}
        {SETTABLE.map(key => <option key={key} value={key}>{POST_STATUSES[key]}</option>)}
      </select>
    </div>
    {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
    {asked && <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <Checkbox className="mt-0.5" checked={agreed === asked} onCheckedChange={(on) => setAgreed(on === true ? asked : '')} />
      <span className="space-y-1">{warnings.map(line => <span key={line} className="block">{line}</span>)}<span className="block font-medium">Ya, lanjutkan.</span></span>
    </label>}
    {error && <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
    <DialogFooter>
      <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
      <Button type="submit" disabled={busy || !!problem || !Object.keys(edit).length || (!!asked && agreed !== asked)}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
    </DialogFooter>
  </form></DialogContent></Dialog>
}

/** Jadwalkan: a time on the site's clock, which the connector converts and checks. */
export function ScheduleDialog({ post, clock, onSave, onClose }: { post: Post; clock: Pick<PostList, 'now' | 'timezone' | 'cron_late'>; onSave: (at: string) => Promise<void>; onClose: () => void }) {
  const [at, setAt] = useState(post.status === 'future' ? post.date.slice(0, 16) : '')
  return <FormDialog title={`Jadwalkan ${POST_TYPES[post.type].toLowerCase()}`} submit="Jadwalkan" busyLabel="Menjadwalkan…" canSubmit={!!at} onClose={onClose}
    description={`WordPress menerbitkan "${post.title || 'Tanpa judul'}" pada waktu ini.`} onSubmit={() => onSave(at)}>
    <div className="grid gap-2">
      <Label htmlFor="post-at">Waktu terbit</Label>
      <Input id="post-at" type="datetime-local" required value={at} onChange={(event) => setAt(event.target.value.slice(0, 16))} />
      <p className="text-xs text-muted-foreground">Memakai jam situs ({clock.timezone}). Di sana sekarang {wallTime(clock.now, LOCALE)}.</p>
    </div>
    <p className="text-xs text-muted-foreground">{PUBLISH_WARNING.replace('Langsung tampil', 'Saat terbit, langsung tampil')}</p>
    {clock.cron_late && <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">{POST_MESSAGES.cron}</p>}
  </FormDialog>
}

/** Tambah kategori to several posts: one category beside those each already has. */
export function AddCategoryDialog({ site, count, onSave, onClose }: { site: Site; count: number; onSave: (category: number) => Promise<void>; onClose: () => void }) {
  const [chosen, setChosen] = useState<PostTerm | null>(null)
  return <FormDialog title="Tambah kategori" submit="Tambah" busyLabel="Menambah…" canSubmit={!!chosen} onClose={onClose}
    description={`Kategori ini ditambahkan ke ${count} pos, di samping kategori yang sudah ada.`} onSubmit={() => onSave(chosen!.id)}>
    <CategoryPicker siteId={site.id} chosen={chosen ? [chosen] : []} onToggle={(term, on) => setChosen(on ? term : null)} />
  </FormDialog>
}
