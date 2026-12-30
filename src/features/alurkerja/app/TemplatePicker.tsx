/** @jsxImportSource react */
import type { WorkflowSchemaV1 } from '@/features/alurkerja/contract'
import { WORKFLOW_TEMPLATES, type WorkflowTemplate } from '@/features/alurkerja/templates'

const BLANK = { id: '', emoji: '📄', title: 'Kosong', description: 'Mulai dengan satu tugas dan susun sendiri.' }

/** What a new workflow starts from: one built-in template, or nothing (`null`). `schema` is that of the chosen one. */
export function TemplatePicker({ value, schema, onChange }: { value: WorkflowTemplate | null; schema: WorkflowSchemaV1 | null; onChange: (template: WorkflowTemplate | null) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Mulai dari</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {[BLANK, ...WORKFLOW_TEMPLATES].map((option) => (
          <label
            key={option.id}
            className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:border-primary/50 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name="ak-wf-template"
              className="sr-only"
              checked={option.id === (value?.id ?? '')}
              onChange={() => onChange(WORKFLOW_TEMPLATES.find((t) => t.id === option.id) ?? null)}
            />
            <span aria-hidden className="text-lg leading-6">{option.emoji}</span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">{option.title}</span>
              <span className="block text-xs text-muted-foreground">{option.description}</span>
            </span>
          </label>
        ))}
      </div>
      {schema && (
        <div className="space-y-1.5 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">{schema.tasks.length} tugas</p>
          <ol className="list-decimal space-y-0.5 pl-4">{schema.tasks.map((task) => <li key={task.key}>{task.title}</li>)}</ol>
          {schema.tasks.some((task) => task.kind === 'approval') && <p>Untuk sementara Anda menjadi penyetujunya. Ganti pada tugas persetujuannya sebelum menerbitkan.</p>}
        </div>
      )}
    </fieldset>
  )
}
