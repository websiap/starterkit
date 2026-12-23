/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { request, type Workspace } from '@/ui/shared'
import type { CodePolicy, PaymentRules, SavedRules } from '../contract'
import { Field } from './fields'

// `Transfer & denda` (SPEC 3, 6.12): what happens with transfers and with a balance. Central admin.

export function PaymentRulesDialog({ onClose }: { onClose: () => void }) {
  const rules = useQuery<PaymentRules>({ queryKey: ['/api/bimbel/payment-rules'], gcTime: 0 }).data
  if (!rules) return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}><DialogContent><DialogHeader><DialogTitle>Transfer & denda</DialogTitle></DialogHeader><Skeleton className="h-60 w-full" /></DialogContent></Dialog>
  return <RulesForm initial={rules} onClose={onClose} />
}

const Option = ({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) => (
  <label className="flex items-start justify-between gap-4 text-sm"><span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span><Switch className="mt-0.5" checked={checked} onCheckedChange={onChange} /></label>
)
/** Fields that belong to the option above them. */
const Inset = ({ children }: { children: ReactNode }) => <div className="grid gap-4 border-l-2 pl-4">{children}</div>

function RulesForm({ initial, onClose }: { initial: PaymentRules; onClose: () => void }) {
  const [rules, setRules] = useState(initial)
  const { refresh } = useOutletContext<Workspace>()
  const set = (change: Partial<PaymentRules>) => setRules(current => ({ ...current, ...change }))
  return (
    <FormDialog title="Transfer & denda" description="Berlaku untuk semua cabang." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async () => {
        const saved = await request<SavedRules>('/api/bimbel/payment-rules', 'PUT', rules)
        toast.success(!saved.verifyTransfers && saved.waiting ? `Tersimpan. ${saved.waiting} transfer yang sudah menunggu tetap harus diverifikasi.` : 'Tersimpan.')
        refresh() // the sidebar shows `Transfer` only while it is needed
        onClose()
      }}>
      <div className="-mx-1 grid max-h-[60vh] gap-4 overflow-y-auto px-1">
        <Option label="Verifikasi transfer" checked={rules.verifyTransfers} onChange={verifyTransfers => set({ verifyTransfers })}
          hint="Transfer menunggu sampai dicocokkan dengan mutasi rekening; baru setelah itu kwitansi terbit dan kas tercatat. Bila mati, transfer langsung diterima. Tunai tidak pernah menunggu." />
        {rules.verifyTransfers && <Inset>
          <Field label="Rekening tujuan" htmlFor="rule-account" hint="Ikut di pesan tagihan WhatsApp."><Textarea id="rule-account" rows={2} maxLength={300} value={rules.transferInfo} placeholder="BCA 123 456 7890 a.n. …" onChange={e => set({ transferInfo: e.target.value })} /></Field>
          <Option label="Kode unik" checked={rules.uniqueCode} onChange={uniqueCode => set({ uniqueCode })} hint="Nominal di pesan ditambah Rp 1–999 supaya transfernya mudah dikenali." />
          {rules.uniqueCode && <Field label="Uang dari kode unik" htmlFor="rule-policy">
            <Select value={rules.uniqueCodePolicy} onValueChange={value => set({ uniqueCodePolicy: value as CodePolicy })}>
              <SelectTrigger id="rule-policy" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="pendapatan">Masuk kas, Pendapatan lain</SelectItem><SelectItem value="saldo">Masuk saldo siswa</SelectItem></SelectContent>
            </Select>
          </Field>}
        </Inset>}
        <Option label="Pakai saldo otomatis" checked={rules.autoApplyBalance} onChange={autoApplyBalance => set({ autoApplyBalance })} hint="Tagihan baru langsung dibayar dari saldo siswa, bila ada." />
      </div>
    </FormDialog>
  )
}
