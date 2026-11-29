/** @jsxImportSource react */
// Pieces shared by the template list and editor.
import type { TemplateError, TemplateStatus } from '@/features/cms/templates/contract'
import { Badge } from '@/ui/components/badge'

const LABEL: Record<TemplateStatus, string> = { draft: 'Draf', published: 'Terbit', changed: 'Ada perubahan' }

export function TemplateStatusBadge({ status }: { status: TemplateStatus }) {
  return <Badge variant={status === 'published' ? 'default' : status === 'changed' ? 'outline' : 'secondary'}>{LABEL[status]}</Badge>
}

export const VIEW_LABEL = { list: 'Daftar', detail: 'Detail' } as const

/** Layout errors with the path of the node they belong to. */
export function ErrorList({ errors }: { errors: TemplateError[] }) {
  return errors.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4">
    {errors.map(error => <li key={error.path + error.message}><code className="text-xs">{error.path}</code>: {error.message}</li>)}
  </ul>
}
