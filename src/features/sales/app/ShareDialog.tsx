/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Check, Copy, ExternalLink, MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { whatsappLink } from '@/features/contacts/app/ContactDrawer'
import type { Contact } from '@/features/contacts/contract'
import { useMoney } from '@/features/ledger/app/ui'
import type { BusinessProfile } from '@/features/ledger/profile'
import { SHARE_PATH, type ShareKind, type ShareState } from '../contract'

const NOUN: Record<ShareKind, string> = { invoice: 'faktur', estimate: 'penawaran' }
const API: Record<ShareKind, string> = { invoice: 'invoices', estimate: 'estimates' }

/**
 * "Bagikan": the public link of an invoice or estimate (made when the dialog opens, the same one each time), to copy or
 * send by WhatsApp, and the ways to end it: a new link (the old one stops working) or stopping sharing.
 */
export function ShareDialog({ kind, id, number, contactId, contactName, amount, open, onClose }: {
  kind: ShareKind
  id: number
  number: string
  contactId: number
  contactName: string
  /** An invoice's amount still owed (`customerOwes`), an estimate's total. */
  amount: number
  open: boolean
  onClose: () => void
}) {
  const { format } = useMoney()
  const [token, setToken] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [confirming, setConfirming] = useState<'renew' | 'stop' | null>(null)
  const profile = useQuery<BusinessProfile>({ queryKey: ['/api/ledger/profile'], enabled: open }).data
  const contact = useQuery<Contact>({ queryKey: [`/api/contacts/${contactId}`], enabled: open }).data

  useEffect(() => {
    if (!open) return
    setToken(null); setProblem(null); setCopied(false)
    request<ShareState>(`/api/${API[kind]}/${id}/share`, 'POST').then((state) => setToken(state.token), (error) => setProblem(error instanceof Error ? error.message : 'Gagal membuat tautan.'))
  }, [open, kind, id])

  const link = token ? `${location.origin}${SHARE_PATH[kind]}/${token}` : ''
  const label = `${kind === 'invoice' ? 'Faktur' : 'Penawaran'} ${number}`
  const message = `Halo ${contactName}, berikut ${label}${profile?.name ? ` dari ${profile.name}` : ''} ${kind === 'invoice' ? 'dengan sisa tagihan' : 'sebesar'} ${format(amount)}: ${link}`
  const whatsapp = contact ? whatsappLink(contact.whatsapp || contact.phone) : null
  const whatsappUrl = `${whatsapp ?? 'https://wa.me/'}?text=${encodeURIComponent(message)}`

  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { toast.error('Tautan tidak bisa disalin. Salin manual dari kolom.') }
  }

  async function change(mode: 'renew' | 'stop') {
    const state = await request<ShareState>(`/api/${API[kind]}/${id}/share`, mode === 'renew' ? 'PUT' : 'DELETE')
    if (mode === 'stop') { toast.success('Berbagi dihentikan. Tautan lama tidak berlaku lagi.'); onClose() } else { setToken(state.token); setCopied(false); toast.success('Tautan baru dibuat. Tautan lama tidak berlaku lagi.') }
  }

  return <>
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bagikan {label}</DialogTitle>
          <DialogDescription>Siapa pun yang punya tautan ini bisa melihat dan mencetak {NOUN[kind]} ini tanpa masuk, dan hanya {NOUN[kind]} ini.</DialogDescription>
        </DialogHeader>
        {problem && <Alert variant="destructive"><AlertCircle /><AlertDescription>{problem}</AlertDescription></Alert>}
        {!problem && (token === null ? <Skeleton className="h-9 w-full" /> : <div className="flex gap-2">
          <Input readOnly value={link} aria-label="Tautan publik" onFocus={(event) => event.currentTarget.select()} />
          <Button type="button" variant="outline" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}{copied ? 'Tersalin' : 'Salin'}</Button>
        </div>)}
        {token && <div className="flex flex-wrap gap-2">
          <Button type="button" asChild><a href={whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle />Kirim lewat WhatsApp</a></Button>
          <Button type="button" variant="outline" asChild><a href={link} target="_blank" rel="noreferrer"><ExternalLink />Buka halaman</a></Button>
        </div>}
        {token && !whatsapp && contact && <p className="text-xs text-muted-foreground">{contactName} belum punya nomor WhatsApp atau telepon, jadi WhatsApp akan meminta Anda memilih penerima.</p>}
        {token && <DialogFooter className="sm:justify-between">
          <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirming('stop')}>Hentikan berbagi</Button>
          <Button type="button" variant="ghost" onClick={() => setConfirming('renew')}>Buat tautan baru</Button>
        </DialogFooter>}
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={confirming !== null} onOpenChange={(next) => { if (!next) setConfirming(null) }} destructive confirmLabel={confirming === 'stop' ? 'Hentikan berbagi' : 'Buat tautan baru'}
      title={confirming === 'stop' ? 'Hentikan berbagi?' : 'Buat tautan baru?'}
      description={confirming === 'stop' ? 'Tautan yang sudah dikirim berhenti berlaku. Anda bisa membuat tautan baru kapan saja.' : 'Tautan yang sudah dikirim berhenti berlaku dan diganti tautan baru.'}
      onConfirm={() => change(confirming!)} />
  </>
}
