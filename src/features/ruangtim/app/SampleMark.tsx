/** @jsxImportSource react */
// Sample data on screen (SPEC "Data contoh"): the offer in the owner's setup, the "Data contoh" badge in the top bar
// and the banner on Beranda while it is there, and the dialog that removes it. Making or removing it reloads the app:
// every cached list changes at once.
import { useRef, useState, type FormEvent } from 'react'
import { FlaskConical, Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import type { Me } from '../contract'
import { act } from './tasks'

const AMBER = 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 dark:hover:bg-amber-950/60'
const RESET_WORD = 'HAPUS'
const SAMPLE_PATH = '/api/admin/ruangtim/sample'

const isOwner = (me: Me) => me.role === 'owner'

/** What sample data is, in one place for the offer, the badge, and the banner. */
const EXPLAINED = 'Perusahaan fiktif "CV Karya Bangun Nusantara" dengan 9 rekan kerja, lima ruang, tugas di setiap tahap, chat, pengumuman, jadwal, pertanyaan rutin, dan riwayat sebulan untuk Laporan. Rekan contoh tidak bisa masuk dan tidak menerima email.'

/** The owner of an empty workspace: try Ruang Tim with sample data first. */
export function SampleOffer({ me }: { me: Me }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  if (!isOwner(me) || me.company.sample) return null
  async function make() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    const made = await act(SAMPLE_PATH, 'POST', {})
    if (made) location.assign('/app')
    else { pending.current = false; setBusy(false) }
  }
  return <>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-3 py-2.5 text-sm">
      <FlaskConical className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">Belum yakin? Coba dulu dengan data contoh, lalu hapus sekaligus saat siap mulai.</span>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Isi data contoh</Button>
    </div>
    <Dialog open={open} onOpenChange={next => !pending.current && setOpen(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Coba dengan data contoh?</DialogTitle>
          <DialogDescription>{EXPLAINED}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">Selama data contoh ada, kamu belum bisa mengundang tim. Hapus data contoh kapan saja dari tanda "Data contoh" di bar atas; semua yang dibuat selama mencoba ikut terhapus.</p>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Batal</Button>
          <Button disabled={busy} onClick={() => void make()}>{busy ? 'Membuat…' : 'Isi data contoh'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}

/** Typing HAPUS removes the sample data and everything made while trying it. */
export function SampleResetDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current || word !== RESET_WORD) return
    pending.current = true
    setBusy(true)
    const removed = await act(SAMPLE_PATH, 'DELETE', { confirm: word })
    if (removed) location.assign('/app')
    else { pending.current = false; setBusy(false) }
  }
  return <Dialog open={open} onOpenChange={next => { if (pending.current) return; setWord(''); onOpenChange(next) }}>
    <DialogContent>
      <form onSubmit={event => void submit(event)} className="grid gap-4">
        <DialogHeader>
          <DialogTitle>Hapus data contoh?</DialogTitle>
          <DialogDescription>Rekan, ruang, tugas, chat, pengumuman, jadwal, dan dokumen contoh dihapus, termasuk semua yang kamu buat atau unggah selama mencoba. Akunmu, profil perusahaan, logo, dan HQ tetap ada.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="sample-reset-word">Ketik {RESET_WORD} untuk melanjutkan</Label>
          <Input disabled={busy} id="sample-reset-word" value={word} onChange={event => setWord(event.target.value)} autoComplete="off" autoFocus />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Batal</Button>
          <Button type="submit" variant="destructive" disabled={busy || word !== RESET_WORD}><Trash2 />{busy ? 'Menghapus…' : 'Hapus data contoh'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

/** The top bar's "Data contoh" badge, on every page while sample data is there. */
export function SampleBadge({ me }: { me: Me }) {
  const [open, setOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  if (!me.company.sample) return null
  return <>
    <Button size="sm" variant="outline" className={`h-8 gap-1.5 ${AMBER}`} onClick={() => setOpen(true)}>
      <FlaskConical aria-hidden /><span className="hidden sm:inline">Data contoh</span><span className="sr-only sm:hidden">Data contoh</span>
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ini data contoh</DialogTitle>
          <DialogDescription>{EXPLAINED}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{isOwner(me)
          ? 'Coba sesukamu. Saat siap memakai Ruang Tim sungguhan, hapus data contoh, lalu undang tim.'
          : 'Super User bisa menghapusnya saat siap memakai Ruang Tim sungguhan.'}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Tutup</Button>
          {isOwner(me) && <Button variant="destructive" onClick={() => { setOpen(false); setResetting(true) }}><Trash2 />Hapus data contoh</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <SampleResetDialog open={resetting} onOpenChange={setResetting} />
  </>
}

/** Beranda's reminder for the owner: sample data is still there. */
export function SampleBanner({ me }: { me: Me }) {
  const [resetting, setResetting] = useState(false)
  if (!me.company.sample || !isOwner(me)) return null
  return <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-3 text-sm ${AMBER}`}>
    <FlaskConical className="size-4 shrink-0" />
    <span className="min-w-0 flex-1">Kamu sedang mencoba dengan data contoh. Hapus saat siap memakai Ruang Tim sungguhan, lalu undang tim.</span>
    <Button size="sm" variant="outline" className="bg-background" onClick={() => setResetting(true)}>Hapus data contoh</Button>
    <SampleResetDialog open={resetting} onOpenChange={setResetting} />
  </div>
}
