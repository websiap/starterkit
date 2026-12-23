/** @jsxImportSource react */
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, ExternalLink, Send } from 'lucide-react'
import { toast } from 'sonner'
import { TELEGRAM_CODE_MINUTES, type TelegramLink } from '../contract-automation'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { request } from '@/ui/shared'

const API = '/api/alurkerja/telegram'

/** Connects the caller's Telegram chat. `link` changes by itself: the server tells open pages when the chat is linked. */
export function TelegramConnect({ link, open, onOpenChange }: { link: TelegramLink; open: boolean; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient()
  const [address, setAddress] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function change(next: boolean) {
    if (!next) setAddress(null)
    onOpenChange(next)
  }

  async function act(work: () => Promise<void>, failed: string) {
    setBusy(true)
    try {
      await work()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : failed)
    } finally {
      setBusy(false)
    }
  }
  const connect = () => act(async () => setAddress((await request<{ url: string }>(API, 'POST')).url), 'Gagal membuat tautan.')
  const disconnect = () => act(async () => {
    await request(API, 'DELETE')
    setAddress(null)
    await qc.invalidateQueries({ queryKey: ['/api/alurkerja/notifications'] })
    toast.success('Telegram diputuskan.')
  }, 'Gagal memutuskan Telegram.')

  async function copy() {
    try {
      await navigator.clipboard.writeText(address ?? '')
      toast.success('Tautan disalin.')
    } catch {
      toast.error('Tidak bisa menyalin otomatis.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Notifikasi di Telegram</DialogTitle>
          <DialogDescription>
            {link.chat !== null
              ? `Terhubung dengan ${link.chat}. Semua notifikasi Anda juga dikirim oleh @${link.bot}.`
              : address
                ? `Buka tautan ini di Telegram, lalu tekan Start. Berlaku ${TELEGRAM_CODE_MINUTES} menit, hanya untuk akun Anda.`
                : `Terima pengingat tenggat, tugas baru, dan notifikasi lain dari @${link.bot}, juga saat aplikasi ini tertutup.`}
          </DialogDescription>
        </DialogHeader>
        {link.chat === null && address && (
          <p role="status" className="text-sm text-muted-foreground">Menunggu Anda menekan Start di Telegram…</p>
        )}
        <DialogFooter>
          {link.chat !== null ? (
            <Button variant="outline" disabled={busy} onClick={() => void disconnect()}>Putuskan</Button>
          ) : address ? (
            <>
              <Button variant="outline" onClick={() => void copy()}><Copy className="size-4" />Salin tautan</Button>
              <Button asChild><a href={address} target="_blank" rel="noreferrer"><ExternalLink className="size-4" />Buka Telegram</a></Button>
            </>
          ) : (
            <Button disabled={busy} onClick={() => void connect()}><Send className="size-4" />Hubungkan Telegram</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
