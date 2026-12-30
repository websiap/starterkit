/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import type { FormFieldWidgetV1, PrincipalRef, WorkflowDetail } from '@/features/alurkerja/contract'
import { BATCH_FIELD_TYPES, BATCH_MAX_ROWS, BATCH_TITLE, type BatchIssue } from '@/features/alurkerja/contract-automation'
import { FormSheet } from '@/ui/FormSheet'
import { PasteImport } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import { defaultRoleMap, RoleSelects } from './RoleSelects'

const hint = (field: FormFieldWidgetV1) =>
  field.type === 'date' ? 'Tulis tahun-bulan-tanggal, misalnya 2026-12-31'
    : field.type === 'multi_choice' ? 'Pisahkan beberapa pilihan dengan titik koma'
      : field.options?.length ? `Pilihan: ${field.options.slice(0, 6).join(', ')}` : undefined

/** "Jalankan banyak": who fills the roles, then one run per pasted row. */
export function RunBatch({ workflow, onClose }: { workflow: WorkflowDetail; onClose: () => void }) {
  const schema = workflow.publishedSchema ?? workflow.draft
  const [roleMap, setRoleMap] = useState<Record<string, PrincipalRef>>(() => defaultRoleMap(schema.roleSlots))
  const [pasting, setPasting] = useState(schema.roleSlots.length === 0)

  const fields = useMemo(() => [
    { id: BATCH_TITLE, label: 'Nama eksekusi', aliases: ['judul', 'title', 'nama run'], hint: 'Kosongkan untuk memakai judul alur kerja' },
    ...schema.tasks.flatMap((t) => t.widgets)
      .filter((w): w is FormFieldWidgetV1 => w.kind === 'field' && (BATCH_FIELD_TYPES as readonly string[]).includes(w.type))
      .map((w) => ({ id: w.key, label: w.label, aliases: [w.key], hint: hint(w) })),
  ], [schema])

  const send = (records: Record<string, string>[], preview: boolean) =>
    request(`/api/alurkerja/runs/batch${preview ? '?preview=1' : ''}`, 'POST', { workflowId: workflow.id, roleMap, rows: records })

  if (!pasting) {
    return (
      <FormSheet
        open
        onOpenChange={(open) => !open && onClose()}
        title={`Jalankan banyak: ${workflow.title}`}
        description="Pilih dulu siapa yang mengisi tiap peran. Pilihan ini berlaku untuk semua eksekusi."
        dirty={false}
        submitLabel="Lanjut tempel data"
        onSubmit={() => setPasting(true)}
      >
        <RoleSelects slots={schema.roleSlots} value={roleMap} onChange={setRoleMap} />
      </FormSheet>
    )
  }
  return (
    <PasteImport
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Jalankan banyak: ${workflow.title}`}
      description={`Tempel satu baris untuk setiap eksekusi, paling banyak ${BATCH_MAX_ROWS} baris.`}
      fields={fields}
      example={[fields.map((f) => f.label), fields.map((f) => (f.id === BATCH_TITLE ? `${workflow.title}: contoh` : ''))]}
      maxRows={BATCH_MAX_ROWS}
      preview={(records) => send(records, true) as Promise<BatchIssue[]>}
      commit={async (records) => {
        const { queued } = await send(records, false) as { queued: number }
        return `${queued} eksekusi sedang dibuat. Anda diberi tahu lewat lonceng notifikasi setelah selesai.`
      }}
    />
  )
}
