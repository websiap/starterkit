/** @jsxImportSource react */
// Order > Kirim WhatsApp: the Template WhatsApp filled for this order (on the server), to the buyer or the
// dropshipper; each opens `wa.me` with the message in a new tab.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AdminLink } from './RequireAccess'
import { Loader2, MessageCircle } from 'lucide-react'
import { whatsappLink } from '@/features/shopkit/format'
import type { OrderWhatsapp } from '@/features/shopkit/whatsapp'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { cn } from '@/ui/utils'

export function OrderWhatsappButton({ number }: { number: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button size="sm" variant="outline" onClick={() => setOpen(true)}><MessageCircle />Kirim WhatsApp</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">{open && <Messages number={number} />}</DialogContent>
    </Dialog>
  </>
}

function Messages({ number }: { number: string }) {
  const { data, error } = useQuery<OrderWhatsapp>({ queryKey: [`/api/admin/shopkit/orders/${encodeURIComponent(number)}/whatsapp`], gcTime: 0 })
  const [to, setTo] = useState<'buyer' | 'dropshipper'>('buyer')
  const header = <DialogHeader><DialogTitle>Kirim WhatsApp</DialogTitle>
    <DialogDescription>Pilih pesan; WhatsApp terbuka dengan pesan terisi dan bisa diubah sebelum dikirim.</DialogDescription></DialogHeader>
  if (error) return <>{header}<p className="text-sm text-destructive">{error.message}</p></>
  if (!data) return <>{header}<div className="grid place-items-center py-10 text-muted-foreground"><Loader2 className="animate-spin" /></div></>
  const person = to === 'dropshipper' && data.dropshipper ? data.dropshipper : data.buyer
  return <div className="flex min-h-0 flex-col gap-4">
    {header}
    {data.dropshipper && <div role="radiogroup" aria-label="Penerima" className="flex gap-1">
      {(['buyer', 'dropshipper'] as const).map((value) => <Button key={value} role="radio" aria-checked={to === value} size="sm"
        variant={to === value ? 'secondary' : 'ghost'} onClick={() => setTo(value)}>{value === 'buyer' ? `Pembeli (${data.buyer.name})` : `Dropshipper (${data.dropshipper!.name})`}</Button>)}
    </div>}
    <p className="text-sm text-muted-foreground">Ke {person.name} · {person.phone}</p>
    {data.messages.length === 0 ? <p className="text-sm">Belum ada template.<AdminLink hide className="ml-1 text-primary hover:underline" to="/admin/store/whatsapp">Buat Template WhatsApp.</AdminLink></p>
      : <ul className="space-y-2">{data.messages.map((m) => {
        const link = whatsappLink(person.phone, m.text)
        return <li key={m.id} className="rounded-md border p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">{m.name}</p>
            {link ? <Button size="sm" asChild><a href={link} target="_blank" rel="noopener"><MessageCircle />Buka WhatsApp</a></Button>
              : <span className="text-xs text-destructive">Nomor tidak valid</span>}
          </div>
          <p className={cn('mt-2 line-clamp-6 whitespace-pre-line text-xs text-muted-foreground')}>{m.text}</p>
        </li>
      })}</ul>}
  </div>
}
