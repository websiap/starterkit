/** @jsxImportSource react */
import { useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { useMe } from './me'
import { ResetDialog } from './ResetDialog'

// Marks of sample data (SPEC 13.2): a badge in the top bar of every page (the starter's `header` slot) and a banner on
// Beranda and the guardian portal. Paper gets its CONTOH stamp in print.tsx and on /k/:token.

const AMBER = 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'

function explanation(running: boolean) {
  return running
    ? 'Pembuatan data contoh terhenti sebelum selesai, jadi datanya belum lengkap. Bendahara bisa menghapusnya dan membuatnya lagi.'
    : 'Semua siswa, tagihan, dan transaksi di aplikasi ini fiktif. Coba sesukanya: kuitansi dan laporan tercetak dengan cap CONTOH. Setelah selesai mencoba, bendahara menghapus semuanya dengan Reset, lalu mulai dengan data asli.'
}

/** The top bar's "Data contoh" badge; it opens what it means and, for the bendahara, the reset. */
export function DemoBadge() {
  const { me } = useMe()
  const [open, setOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  if (!me?.demo) return null
  const running = me.demo === 'running'
  return (
    <>
      <Button size="sm" variant="outline" className={`h-8 gap-1.5 ${AMBER}`} onClick={() => setOpen(true)}>
        <FlaskConical aria-hidden />{running ? 'Data contoh belum lengkap' : 'Data contoh'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{running ? 'Data contoh belum lengkap' : 'Ini data contoh'}</DialogTitle><DialogDescription>{explanation(running)}</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Tutup</Button>
            {me.role === 'bendahara' && <Button variant="destructive" onClick={() => { setOpen(false); setResetting(true) }}>Reset data contoh</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {resetting && <ResetDialog demo onClose={() => setResetting(false)} />}
    </>
  )
}

/** The banner on Beranda and the guardian portal. */
export function DemoBanner() {
  const { me } = useMe()
  const [resetting, setResetting] = useState(false)
  if (!me?.demo) return null
  const running = me.demo === 'running'
  return (
    <div role="status" className={`flex flex-col gap-3 rounded-lg border p-4 text-sm sm:flex-row sm:items-center ${AMBER}`}>
      <FlaskConical className="size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{running ? 'Data contoh belum lengkap' : 'Ini data contoh'}</p>
        <p>{explanation(running)}</p>
      </div>
      {me.role === 'bendahara' && <Button variant="outline" className="shrink-0 bg-background" onClick={() => setResetting(true)}>Reset data contoh</Button>}
      {resetting && <ResetDialog demo onClose={() => setResetting(false)} />}
    </div>
  )
}
