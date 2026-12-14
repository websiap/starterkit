/** @jsxImportSource react */
import { PageHeader } from '@/ui/page'
import { MailTemplates } from '../app/MailTemplates'

/** `/admin/email`: the email templates for all events. */
export default function MailPage() {
  return <div className="space-y-6">
    <PageHeader title="Template email" description="Email ke pemesan untuk semua acara. Setiap acara bisa punya versinya sendiri, dari menu Template email di acara itu." />
    <MailTemplates />
  </div>
}
