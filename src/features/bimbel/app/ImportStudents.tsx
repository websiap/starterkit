/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { PasteImport, type ImportField } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import type { Program } from '../contract'
import { branchParam } from './branch'
import { ProgramSelect, useEnrollment, useOpenPrograms } from './EnrollFields'
import { Field } from './fields'
import { notify } from './labels'

const IMPORT_FIELDS: ImportField[] = [
  { id: 'name', label: 'Nama', required: true, aliases: ['nama siswa'] },
  { id: 'birthDate', label: 'Tanggal lahir', required: true, aliases: ['tgl lahir'], hint: 'YYYY-MM-DD atau DD/MM/YYYY' },
  { id: 'grade', label: 'Kelas', required: true, hint: 'TK atau 1–12' },
  { id: 'parentName', label: 'Nama orang tua', required: true, aliases: ['orang tua', 'wali'] },
  { id: 'parentPhone', label: 'HP orang tua', required: true, aliases: ['hp', 'telepon', 'no hp'] },
  { id: 'birthPlace', label: 'Tempat lahir' },
  { id: 'address', label: 'Alamat' },
]
const IMPORT_EXAMPLE = [['Nama', 'Tanggal lahir', 'Kelas', 'Nama orang tua', 'HP orang tua'], ['Rina Putri', '12/04/2014', '4', 'Ibu Rina', '081234567890']]

type Props = { branchId: number | null; onClose: () => void }

/**
 * `Impor siswa`: first the program the pasted students join, then the cells. They are students who already attend: no
 * one-time fees, and their first invoice comes with the next `Buat tagihan`.
 */
export function ImportStudents({ branchId, onClose }: Props) {
  const programs = useOpenPrograms(branchId)
  return programs ? <Import branchId={branchId} programs={programs} onClose={onClose} /> : <Skeleton className="h-10 w-full" />
}

function Import({ branchId, programs, onClose }: Props & { programs: Program[] }) {
  const { choice, setProgram, program, startOn, setStart } = useEnrollment(programs)
  const [ready, setReady] = useState(false)
  const url = `/api/bimbel/students/import`
  const query = branchParam(branchId)
  if (!ready) {
    return (
      <FormDialog title="Impor siswa" description="Untuk siswa yang sudah berjalan: biaya sekali bayar tidak ditagih, dan tagihan pertamanya terbit pada Buat tagihan berikutnya." submit="Lanjut" busyLabel="Lanjut" onClose={onClose} onSubmit={async () => setReady(true)}>
        <Field label="Masukkan ke program" htmlFor="im-program"><ProgramSelect id="im-program" programs={programs} value={choice} onChange={setProgram} optional /></Field>
        {program && <Field label="Mulai" htmlFor="im-start"><Input id="im-start" type="date" value={startOn} onChange={e => setStart(e.target.value)} required /></Field>}
      </FormDialog>
    )
  }
  return (
    <PasteImport open onOpenChange={(open) => { if (!open) onClose() }} title="Impor siswa" description={`Salin sel dari Excel atau Google Sheets. ${program ? `Semua masuk program ${program.name}.` : 'Belum masuk program mana pun.'}`}
      fields={IMPORT_FIELDS} example={IMPORT_EXAMPLE}
      preview={async (records) => (await request<{ issues: { row: number; field?: string; message: string }[] }>(`${url}/preview${query}`, 'POST', { records })).issues}
      commit={async (records) => {
        const result = await request<{ created: number; notices: string[] }>(`${url}${query}`, 'POST', { records, programId: program?.id ?? null, startOn })
        notify(result.notices, toast)
        return `${result.created} siswa ditambahkan.`
      }} />
  )
}
