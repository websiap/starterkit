/** @jsxImportSource react */
// Recording incidents and what happened to them. The admin's pages use the detail with their own `save`.
import { useState } from 'react'
import { toast } from './toast'
import { MapPin, Mic, Square, Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { FormSheet } from '@/ui/FormSheet'
import { INCIDENT_STATUS, checkIncident, recentPlaces, type Incident, type IncidentStatus, type UpdateStatus } from '../contract'
import { position, useRecorder } from './device'
import { mapLink, now, when } from './format'
import { newFile, newOp, write } from './live'
import { Choice, FormError, Row, SpeechField, StatusBadge, TimeField, message } from './parts'
import { AudioClip, PhotoPicker, PhotoStrip, usePhotos, type Picked } from './photos'

const STATUSES = (['new', 'handled', 'closed'] as const).map((value) => ({ value, label: INCIDENT_STATUS[value] }))
const two = (value: number) => String(value).padStart(2, '0')

export function IncidentForm({ shift, incidents, onClose }: { shift: { id: string; started_at: number }; incidents: Incident[]; onClose: () => void }) {
  const [time, setTime] = useState<number | null>(null)
  const [place, setPlace] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<IncidentStatus>('new')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = usePhotos()
  const recorder = useRecorder()
  const places = recentPlaces(incidents).filter((known) => known.toLowerCase() !== place.trim().toLowerCase())

  async function save() {
    const fields = checkIncident({ place, description, occurred_at: time ?? now() }, { now: now(), shiftStartedAt: shift.started_at })
    if (typeof fields === 'string') return setError(fields)
    setBusy(true)
    try {
      const id = crypto.randomUUID()
      const where = await position()
      const owner = { shift_id: shift.id, owner_type: 'incident', owner_id: id } as const
      await write(newOp('incident.record', { id, shift_id: shift.id, ...fields, ...where, ...(status === 'new' ? {} : { update: { id: crypto.randomUUID(), status, note: note.trim(), changed_at: now() } }) }), [
        ...picker.photos.map((photo) => newFile({ kind: 'photo', ...owner }, photo.blob, photo.thumb)),
        ...(recorder.clip ? [newFile({ kind: 'audio', ...owner }, recorder.clip.blob)] : []),
      ])
      toast.success('Kejadian tercatat')
      onClose()
    } catch (reason) { setError(message(reason)); setBusy(false) }
  }
  return <FormSheet open onOpenChange={onClose} title="Catat kejadian" dirty={place !== '' || description !== '' || picker.photos.length > 0 || recorder.recording || recorder.clip !== null}
    busy={busy || picker.busy || recorder.recording} onSubmit={() => void save()} submitLabel={busy ? 'Menyimpan…' : 'Simpan'}>
    <FormError>{error}</FormError>
    <TimeField id="incident-time" label="Waktu" value={time} onChange={setTime} disabled={busy} />
    <div className="space-y-2">
      <SpeechField id="incident-place" label="Lokasi" value={place} onChange={setPlace} maxLength={200} placeholder="Contoh: Gerbang utama" disabled={busy} />
      {places.length > 0 && <div className="flex flex-wrap gap-2">{places.map((known) => <button key={known} type="button" disabled={busy} onClick={() => setPlace(known)} className="min-h-9 max-w-full truncate rounded-full border px-3 text-sm hover:bg-muted">{known}</button>)}</div>}
    </div>
    <SpeechField id="incident-description" label="Apa yang terjadi?" value={description} onChange={setDescription} maxLength={2000} rows={4} placeholder="Jelaskan singkat" disabled={busy} />
    <div className="space-y-2">
      <p className="text-sm font-medium">Rekaman suara <span className="font-normal text-muted-foreground">(opsional)</span></p>
      {recorder.recording
        ? <Button type="button" variant="destructive" className="h-11 w-full" onClick={recorder.stop}><Square />Berhenti merekam ({two(Math.floor(recorder.seconds / 60))}:{two(recorder.seconds % 60)})</Button>
        : recorder.clip
          ? <div className="flex items-center gap-2"><audio controls src={recorder.clip.url} className="h-11 min-w-0 flex-1" aria-label="Dengarkan rekaman" /><Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Hapus rekaman" disabled={busy} onClick={recorder.clear}><Trash2 /></Button></div>
          : <Button type="button" variant="outline" className="h-11 w-full" disabled={busy} onClick={() => void recorder.start()}><Mic />Rekam suara</Button>}
      {recorder.error && <p role="alert" className="text-sm text-destructive">{recorder.error}</p>}
    </div>
    <PhotoPicker picker={picker} disabled={busy} />
    <Choice label="Status" value={status} onChange={setStatus} disabled={busy} options={STATUSES} />
    {status !== 'new' && <SpeechField id="incident-note" label="Tindakan" hint="(opsional)" value={note} onChange={setNote} maxLength={1000} rows={2} placeholder="Apa yang sudah dilakukan" disabled={busy} />}
  </FormSheet>
}

export type UpdateFields = { status: UpdateStatus; note: string }
type SaveUpdate = (incident: Incident, update: UpdateFields, photos: Picked[]) => Promise<unknown>

function UpdateForm({ incident, save, onClose, withPhotos }: { incident: Incident; save: SaveUpdate; onClose: () => void; withPhotos: boolean }) {
  const [status, setStatus] = useState<UpdateStatus>(incident.status === 'handled' ? 'closed' : 'handled')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = usePhotos()
  async function submit() {
    setBusy(true)
    try {
      await save(incident, { status, note: note.trim() }, picker.photos)
      toast.success(`Kejadian di ${incident.place}: ${INCIDENT_STATUS[status].toLowerCase()}`)
      onClose()
    } catch (reason) { setError(message(reason)); setBusy(false) }
  }
  return <FormSheet open onOpenChange={onClose} title={`Perkembangan: ${incident.place}`} dirty={note !== '' || picker.photos.length > 0} busy={busy || picker.busy} onSubmit={() => void submit()} submitLabel={busy ? 'Menyimpan…' : 'Simpan'}>
    <FormError>{error}</FormError>
    <Choice label="Status sekarang" value={status} onChange={setStatus} disabled={busy} options={[{ value: 'handled', label: 'Ditangani' }, { value: 'closed', label: 'Selesai' }]} />
    <SpeechField id="update-note" label="Tindakan" hint="(opsional)" value={note} onChange={setNote} maxLength={1000} rows={3} placeholder="Apa yang sudah dilakukan" disabled={busy} />
    {withPhotos && <PhotoPicker picker={picker} disabled={busy} />}
  </FormSheet>
}

/** An incident with its timeline. Without `save` it can only be read. */
export function IncidentDetail({ incident, onClose, save, withPhotos = false }: { incident: Incident | null; onClose: () => void; save?: SaveUpdate; withPhotos?: boolean }) {
  const [updating, setUpdating] = useState(false)
  const close = () => { setUpdating(false); onClose() }
  return <>
    <DetailDrawer open={incident !== null} onOpenChange={close} title={incident?.place} status={incident && <StatusBadge status={incident.status} />}
      subtitle={incident && [when(incident.occurred_at), incident.officer, incident.shift_name && `Shift ${incident.shift_name}`].filter(Boolean).join(' · ')}
      actions={incident && (save && incident.status !== 'closed' || incident.lat !== null) && <>
        {save && incident.status !== 'closed' && <Button className="h-11" onClick={() => setUpdating(true)}>Catat perkembangan</Button>}
        {incident.lat !== null && incident.lng !== null && <Button asChild variant="outline" className="h-11"><a href={mapLink(incident.lat, incident.lng)} target="_blank" rel="noreferrer"><MapPin />Lihat peta</a></Button>}
      </>}>
      {incident && <div className="space-y-6">
        <p className="text-sm whitespace-pre-wrap">{incident.description}</p>
        {incident.audio.map((id) => <AudioClip key={id} id={id} />)}
        <PhotoStrip ids={incident.photos} label="Foto kejadian" />
        <section className="space-y-3"><h3 className="text-sm font-semibold">Perkembangan</h3>
          {incident.updates.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada perkembangan.</p> : <ol className="space-y-4">{incident.updates.map((update) => <li key={update.id} className="space-y-2 text-sm">
            <p className="flex flex-wrap items-center gap-2"><StatusBadge status={update.status} /><time className="text-muted-foreground tabular-nums">{when(update.changed_at)}</time>{update.officer && <span className="text-muted-foreground">{update.officer}{update.shift_id === null && ' (admin)'}</span>}</p>
            {update.note && <p className="whitespace-pre-wrap">{update.note}</p>}
            <PhotoStrip ids={update.photos} label="Foto perkembangan" />
          </li>)}</ol>}
        </section>
      </div>}
    </DetailDrawer>
    {updating && incident && save && <UpdateForm incident={incident} save={save} withPhotos={withPhotos} onClose={() => setUpdating(false)} />}
  </>
}

export const IncidentRow = ({ incident, onOpen, fresh }: { incident: Incident; onOpen: () => void; fresh?: boolean }) => <Row onOpen={onOpen}
  title={<>{fresh && <span title="Belum dibuka" className="mr-2 inline-block size-2.5 rounded-full bg-primary"><span className="sr-only">Belum dibuka: </span></span>}{incident.description}</>}
  detail={[incident.place, when(incident.occurred_at), incident.officer].filter(Boolean).join(' · ')} aside={<StatusBadge status={incident.status} />} />
