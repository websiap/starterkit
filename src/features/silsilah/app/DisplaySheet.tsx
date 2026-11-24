/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { RequestError, request } from '@/ui/shared'
import { TERMINOLOGY_OPTIONS } from '../settings'
import type { Translator } from '../shared/i18n'
import type { Person } from '../shared/types'
import { FocusPersonPicker } from './tree/FocusPersonPicker'

/** The **Tampilan** sheet: who "Ini saya" is (kept on the account) and the kinship terms (kept in this browser). */
export function DisplaySheet({ open, onOpenChange, people, userId, mePersonId, terminology, onTerminology, onMeChanged, t }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  people: Person[]
  userId: number
  mePersonId: string | null
  terminology: string
  onTerminology: (value: string) => void
  onMeChanged: (personId: string | null) => void
  t: Translator
}) {
  const [busy, setBusy] = useState(false)

  async function setMe(personId: string | null) {
    setBusy(true)
    try {
      await request(`/api/silsilah/access/${userId}`, 'PATCH', { personId })
      onMeChanged(personId)
      toast.success(personId ? 'Ditandai sebagai Anda.' : 'Tautan ke orang dilepas.')
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal menyimpan. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent className="w-full sm:max-w-md">
      <SheetHeader>
        <SheetTitle>Tampilan</SheetTitle>
        <SheetDescription>Atur sudut pandang pohon dan istilah kekerabatan.</SheetDescription>
      </SheetHeader>
      <div className="space-y-6 px-4">
        <div className="space-y-2">
          <Label>Ini saya</Label>
          <p className="text-sm text-muted-foreground">Istilah seperti "Paman" atau "Sepupu" dihitung dari orang ini, dan pohon dibuka padanya.</p>
          <div className="silsilah-tree rounded-lg">
            <FocusPersonPicker people={people} personId={mePersonId ?? undefined} emptyLabel="Pilih orangnya" label="Ini saya" onSelect={(id) => void setMe(id)} t={t} />
          </div>
          {mePersonId ? <Button disabled={busy} onClick={() => void setMe(null)} size="sm" variant="outline">Lepas tautan</Button> : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="silsilah-terminology">Istilah kekerabatan</Label>
          <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" id="silsilah-terminology" onChange={(event) => onTerminology(event.target.value)} value={terminology}>
            {TERMINOLOGY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <p className="text-sm text-muted-foreground">Hanya berlaku di peramban ini.</p>
        </div>
      </div>
    </SheetContent>
  </Sheet>
}
