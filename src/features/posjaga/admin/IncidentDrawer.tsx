/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { request } from '@/ui/shared'
import { IncidentDetail } from '../app/incident-forms'
import type { Incident } from '../contract'

/** An incident by id, with the admin's updates. `known` shows while the full record loads. */
export function IncidentDrawer({ id, known, onClose }: { id: string | null; known?: Incident; onClose: () => void }) {
  const { data } = useQuery<Incident>({ queryKey: [`/api/admin/posjaga/incidents/${id}`], enabled: id !== null })
  return <IncidentDetail incident={id === null ? null : data ?? known ?? null} onClose={onClose} save={(incident, update) => request(`/api/admin/posjaga/incidents/${incident.id}/updates`, 'POST', update)} />
}
