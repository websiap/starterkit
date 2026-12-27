/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { EventWorkspace, useEvent } from './EventWorkspace'
import { useCanManage } from './format'
import { MailTemplates } from './MailTemplates'

/** `/app/acara/:id/email`: this event's own email templates, over the ones for all events. */
export default function EventMailPage() {
  return <EventWorkspace><Templates /></EventWorkspace>
}

function Templates() {
  const event = useEvent()
  const canManage = useCanManage()
  return <div className="space-y-6">
    <div className="space-y-1"><h2 className="text-xl font-semibold">Template email</h2>
      <p className="text-sm text-muted-foreground">Email ke pemesan untuk acara ini. Yang tidak diubah mengikuti {canManage ? <Link to="/admin/email" className="underline underline-offset-4">template semua acara</Link> : 'template semua acara'}.</p></div>
    <MailTemplates key={event.id} eventId={event.id} />
  </div>
}
