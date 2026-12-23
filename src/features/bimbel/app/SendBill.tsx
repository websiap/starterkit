/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BellRing, Send } from 'lucide-react'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { invoiceText, rupiah, type Invoice, type OpenInvoices, type SentBill } from '../contract'
import { reminderMessage, waLink } from '../wa'
import { Warn } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'

// Telling a parent what is open (SPEC 6.7, 6.12). With unique codes on, `Kirim tagihan` first makes the exact amount to
// transfer; otherwise `Ingatkan` opens WhatsApp at once.

type Debtor = { studentId: number; studentName: string; parentName: string; parentPhone: string }

/** The action for a student's open invoices: its label and icon, `send`, and the dialog it may open. */
export function useSendBill() {
  const defaults = useDefaults()
  const [sending, setSending] = useState<{ debtor: Debtor; invoices: number[] } | null>(null)
  const codes = defaults?.uniqueCode ?? false
  return {
    label: codes ? 'Kirim tagihan' : 'Ingatkan', icon: codes ? Send : BellRing,
    send(debtor: Debtor, invoices: (Parameters<typeof reminderMessage>[2][number] & { id: number })[]) {
      if (codes) setSending({ debtor, invoices: invoices.map(invoice => invoice.id) })
      else window.open(waLink(debtor.parentPhone, reminderMessage(defaults?.businessName ?? '', debtor.studentName, invoices, { account: defaults?.verifyTransfers ? defaults.transferInfo : '' })), '_blank', 'noopener')
    },
    dialog: sending && <SendBillDialog {...sending} onClose={() => setSending(null)} />,
  }
}

function SendBillDialog({ debtor, invoices, onClose }: { debtor: Debtor; invoices: number[]; onClose: () => void }) {
  const open = useQuery<OpenInvoices>({ queryKey: [`/api/bimbel/students/${debtor.studentId}/invoices`], gcTime: 0 }).data?.items
  const [picked, setPicked] = useState(new Set(invoices))
  const [sent, setSent] = useState<{ bill: SentBill; invoices: Invoice[] } | null>(null)
  if (sent) return <SentDialog debtor={debtor} {...sent} onClose={onClose} />
  const toggle = (id: number, on: boolean) => setPicked((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next })
  const chosen = open?.filter(invoice => picked.has(invoice.id)) ?? []
  return (
    <FormDialog title="Kirim tagihan" description={`${debtor.studentName}, wali ${debtor.parentName}`} submit="Buat pesan" busyLabel="Membuat…" canSubmit={chosen.length > 0} onClose={onClose}
      onSubmit={async () => setSent({ bill: await request<SentBill>(`/api/bimbel/students/${debtor.studentId}/transfer-request`, 'POST', { invoices: chosen.map(invoice => invoice.id) }), invoices: chosen })}>
      {!open ? <Skeleton className="h-24 w-full" /> : (
        <ul className="max-h-[45vh] divide-y overflow-y-auto rounded-lg border">
          {open.map(invoice => (
            <li key={invoice.id}><label className="flex items-start gap-3 p-3 text-sm"><Checkbox className="mt-0.5" checked={picked.has(invoice.id)} onCheckedChange={value => toggle(invoice.id, value === true)} />
              <span className="min-w-0 flex-1">{invoice.lines.map(line => <span key={line.id} className="block">{line.description}</span>)}<span className="block text-xs text-muted-foreground">jatuh tempo {fullDate(invoice.dueOn)}{invoice.waiting && ' · transfer menunggu verifikasi'}</span></span>
              <span className="whitespace-nowrap tabular-nums">{rupiah(invoice.owed)}</span></label></li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Orang tua diminta mentransfer nominal yang tepat dengan kode unik, supaya transfernya mudah dikenali di mutasi rekening.</p>
    </FormDialog>
  )
}

/** The amount to transfer and the message with it. */
function SentDialog({ debtor, bill, invoices, onClose }: { debtor: Debtor; bill: SentBill; invoices: Invoice[]; onClose: () => void }) {
  const defaults = useDefaults()
  const message = reminderMessage(defaults?.businessName ?? '', debtor.studentName, invoices, { account: defaults?.transferInfo ?? '', code: bill.code, payable: bill.payable })
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Kirim tagihan</DialogTitle><DialogDescription>{debtor.studentName}: {invoices.map(invoiceText).join('; ')}</DialogDescription></DialogHeader>
        <div className="space-y-1 rounded-lg border p-4 text-sm">
          <div className="flex justify-between gap-4"><span className="text-muted-foreground">Tagihan</span><span className="tabular-nums">{rupiah(bill.amount)}</span></div>
          {bill.code !== null && <div className="flex justify-between gap-4"><span className="text-muted-foreground">Kode unik</span><span className="tabular-nums">+{bill.code}</span></div>}
          <div className="mt-2 border-t pt-2"><div className="text-xs text-muted-foreground">Nominal yang harus ditransfer</div><div className="text-2xl font-semibold tabular-nums">{rupiah(bill.payable)}</div></div>
        </div>
        {bill.code !== null ? <p className="text-sm text-muted-foreground">{bill.reused ? 'Tagihan ini sudah pernah dikirim; kodenya tetap sama.' : 'Kode baru dibuat.'} Berlaku sampai {fullDate(bill.expiresOn)}.</p>
          : <Warn>Kode unik habis. Cocokkan transfer ini secara manual.</Warn>}
        <details className="min-w-0 text-sm"><summary className="cursor-pointer text-muted-foreground">Lihat isi pesan</summary><pre className="mt-2 max-h-[30vh] overflow-y-auto rounded-lg bg-muted/60 p-3 font-sans text-xs break-words whitespace-pre-wrap">{message}</pre></details>
        <Button asChild className="w-full"><a href={waLink(debtor.parentPhone, message)} target="_blank" rel="noopener noreferrer"><Send />Kirim lewat WhatsApp</a></Button>
      </DialogContent>
    </Dialog>
  )
}
