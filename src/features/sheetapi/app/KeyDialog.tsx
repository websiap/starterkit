/** @jsxImportSource react */
import { useNavigate } from 'react-router-dom'
import { Copy } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { copyText } from './clipboard'

export function KeyDialog({ issuedKey, onClose, next }: { issuedKey: string; onClose: () => void; next?: string }) {
  const navigate = useNavigate()
  function close() { onClose(); if (next) void navigate(next) }
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{next ? 'API berhasil dibuat' : 'Kunci API baru'}</DialogTitle><DialogDescription>Salin kunci ini dan simpan dengan aman. Kunci tidak dapat dilihat lagi setelah dialog ditutup.</DialogDescription></DialogHeader>
      <code className="min-w-0 break-all rounded-md bg-muted p-3 text-sm">{issuedKey}</code>
      <DialogFooter>
        <Button variant="outline" onClick={() => void copyText(issuedKey, 'Kunci disalin.')}><Copy />Salin kunci</Button>
        <Button onClick={close}>{next ? 'Buka detail API' : 'Selesai'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
