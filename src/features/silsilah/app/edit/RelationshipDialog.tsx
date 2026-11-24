/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import type { RelationshipWrite } from '../../contract'
import type { FamilyRelationship } from '../../shared/types'
import { FORMER_SUBTYPES, SUBTYPES } from '../../shared/validation'
import { Field, SUBTYPE_LABELS, reportFailure, selectClass } from './common'

/** Changes the subtype and dates of a relationship, or deletes it. `names` is what the dialog calls the two people. */
export function RelationshipDialog({ relationship, names, onOpenChange }: { relationship: FamilyRelationship; names: string; onOpenChange: (open: boolean) => void }) {
  const [subtype, setSubtype] = useState(relationship.subtype)
  const [marriageDate, setMarriageDate] = useState(relationship.marriageDate ?? '')
  const [divorceDate, setDivorceDate] = useState(relationship.divorceDate ?? '')
  const [version, setVersion] = useState(relationship.version)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const partner = relationship.kind === 'partner'
  const former = FORMER_SUBTYPES.includes(subtype)

  async function rebase() {
    try {
      const tree = await request<{ relationships: FamilyRelationship[] }>('/api/silsilah/tree')
      const fresh = tree.relationships.find((item) => item.id === relationship.id)
      if (fresh) setVersion(fresh.version)
      else onOpenChange(false)
    } catch { /* the toast already told them */ }
  }

  async function save() {
    setBusy(true)
    try {
      await request<RelationshipWrite>(`/api/silsilah/relationships/${relationship.id}`, 'PATCH', {
        version, subtype, ...(partner ? { marriageDate: marriageDate || null, divorceDate: former ? divorceDate || null : null } : {}),
      })
      toast.success('Hubungan disimpan.')
      onOpenChange(false)
    } catch (error) {
      if (reportFailure(error) === 'conflict') await rebase()
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Dialog open onOpenChange={(open) => { if (!busy) onOpenChange(open) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ubah hubungan</DialogTitle>
          <DialogDescription>{names}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!busy) void save() }}>
          <Field htmlFor="rl-subtype" label="Jenis">
            <select className={selectClass} id="rl-subtype" onChange={(event) => setSubtype(event.target.value as typeof subtype)} value={subtype}>
              {SUBTYPES[relationship.kind].map((value) => <option key={value} value={value}>{SUBTYPE_LABELS[value]}</option>)}
            </select>
          </Field>
          {partner ? <div className="grid grid-cols-2 gap-3">
            <Field htmlFor="rl-marriage" label="Tanggal menikah"><Input id="rl-marriage" onChange={(event) => setMarriageDate(event.target.value)} type="date" value={marriageDate} /></Field>
            {former ? <Field htmlFor="rl-divorce" label="Tanggal bercerai"><Input id="rl-divorce" onChange={(event) => setDivorceDate(event.target.value)} type="date" value={divorceDate} /></Field> : null}
          </div> : null}
          <DialogFooter className="sm:justify-between">
            <Button disabled={busy} onClick={() => setDeleting(true)} type="button" variant="ghost">Hapus hubungan</Button>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => onOpenChange(false)} type="button" variant="outline">Batal</Button>
              <Button disabled={busy} type="submit">{busy ? 'Menyimpan…' : 'Simpan'}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <ConfirmDialog destructive confirmLabel="Hapus" description="Orangnya tetap ada; hanya hubungan ini yang dihapus." onConfirm={async () => {
      try {
        await request(`/api/silsilah/relationships/${relationship.id}?version=${version}`, 'DELETE')
        toast.success('Hubungan dihapus.')
        onOpenChange(false)
      } catch (error) {
        reportFailure(error)
        throw error instanceof Error ? error : new Error('Gagal menghapus.')
      }
    }} onOpenChange={setDeleting} open={deleting} title="Hapus hubungan ini?" />
  </>
}
