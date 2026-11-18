/** @jsxImportSource react */
import type { ComponentType } from 'react'
import { EmptyState, PageHeader } from '@/ui/page'

/** A page of the layout whose feature comes in a later phase (docs/ruangtim/PLAN.md). */
export function ComingSoon({ title, description, icon, what }: { title: string; description: string; icon: ComponentType<{ className?: string }>; what: string }) {
  return <div className="space-y-6">
    <PageHeader title={title} description={description} />
    <EmptyState icon={icon} title="Segera hadir" description={what} />
  </div>
}
