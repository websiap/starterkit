/** @jsxImportSource react */
import { Copy, QrCode } from 'lucide-react'
import type { Link } from '@/features/pintaslink/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { copy, useBase, withoutScheme } from './shared'

/** Shown after a link is made: the short link, ready to copy. */
export function ReadyDialog({ link, onClose, onQr }: { link: Link | null; onClose: () => void; onQr: () => void }) {
  const base = useBase()
  return <Dialog open={link !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>Link siap dibagikan</DialogTitle><DialogDescription className="break-all">Menuju {link?.destination}</DialogDescription></DialogHeader>
      <p className="rounded-md border bg-muted/50 p-3 text-center text-lg font-medium break-all">{withoutScheme(base)}/{link?.code}</p>
      <DialogFooter><Button variant="outline" onClick={onQr}><QrCode />Lihat QR</Button><Button autoFocus onClick={() => void copy(`${base}/${link?.code}`)}><Copy />Salin link</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
