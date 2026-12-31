/** @jsxImportSource react */
// "Terbitkan": asks about what is missing, and afterwards says who sees the timetable now (SPEC 11).
import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet, Printer } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Input } from '@/ui/components/input'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { statusOf } from '../../check'
import type { Draft, DraftInfo } from '../../contract'
import { byId, publishName, publishedOf } from '../../data'
import { compile, open } from '../../rules'
import { Field } from '../bits'
import { useExcel } from '../export/excel'
import { useLinks } from '../links'
import { draftKey, useSchool } from '../school'
import { Share } from './Share'

/** `ask` opens the question for a draft. The dialogs stand outside the list or the board, which lose the draft when it is published. */
export function usePublish() {
  const { state } = useSchool(), [id, ask] = useState<number | null>(null), info = byId(state.drafts, id), close = () => ask(null)
  return { ask, dialogs: info?.status === 'draft' ? <Ask info={info} onClose={close} /> : info?.status === 'published' ? <Done info={info} onClose={close} /> : null }
}

function Ask({ info, onClose }: { info: DraftInfo; onClose: () => void }) {
  const { state, change, refresh } = useSchool(), links = useLinks(), navigate = useNavigate(), { data, error } = useQuery<Draft>({ queryKey: draftKey(info), staleTime: Infinity })
  const status = useMemo(() => data && statusOf(state, open(compile(state), data.placements)), [state, data]), old = publishedOf(state), done = useRef(false)
  const [name, setName] = useState(() => publishName(state, info))
  // Published: the question closes by itself, and what follows it stays open.
  const dialog = { open: true, onOpenChange: () => { if (!done.current) onClose() } }
  if (error) return <ConfirmDialog {...dialog} title="Draf belum bisa dibaca" description={error.message} confirmLabel="Tutup" onConfirm={() => {}} />
  if (!status) return null
  if (status.clashes) return <ConfirmDialog {...dialog} title={`${info.name} belum bisa diterbitkan`} description={`Masih ada ${status.clashes} bentrok. Selesaikan dulu di papan.`} confirmLabel="Buka di papan" onConfirm={() => navigate(links.board(info.id))} />
  const left = status.total - status.placed, { noTeacher } = status
  async function publish() {
    // Something else changed the data: the question comes back with the numbers of now.
    try { await change('publishDraft', { id: info.id, revision: info.revision, name, left, noTeacher }); done.current = true } catch (error) { void refresh(); throw error }
  }
  return <ConfirmDialog {...dialog} title={`Terbitkan ${info.name}?`} confirmLabel={status.complete ? 'Terbitkan' : 'Tetap terbitkan'} onConfirm={publish}
    description={old ? `Jadwal yang terbit sekarang, ${old.name}, diganti dan masuk arsip.` : 'Jadwal ini menjadi jadwal yang dilihat para guru.'}>
    {!status.complete && <ul className="list-disc space-y-1 pl-5 text-sm text-warning">{left > 0 && <li>{left} pertemuan belum mendapat tempat.</li>}{noTeacher > 0 && <li>{noTeacher} pelajaran belum punya guru.</li>}</ul>}
    <Field label="Nama jadwal" hint="Untuk mengenalinya di daftar dan arsip. Guru dan orang tua tidak melihat nama ini.">{id => <Input id={id} maxLength={60} autoComplete="off" value={name} onChange={event => setName(event.target.value)} />}</Field>
  </ConfirmDialog>
}

function Done({ info, onClose }: { info: DraftInfo; onClose: () => void }) {
  const links = useLinks(), excel = useExcel()
  return <Dialog open onOpenChange={onClose}><DialogContent className="sm:max-w-xl"><DialogHeader><DialogTitle>{info.name} sudah terbit</DialogTitle><DialogDescription>Bagikan tautan ini ke guru dan orang tua. Perubahan data sekolah sesudah ini tidak mengubah jadwal yang terbit.</DialogDescription></DialogHeader><Share /><DialogFooter><Button asChild variant="outline"><Link to={links.print(info.id)}><Printer />Cetak</Link></Button><Button variant="outline" onClick={() => void excel(info)}><FileSpreadsheet />Unduh Excel</Button><Button onClick={onClose}>Selesai</Button></DialogFooter></DialogContent></Dialog>
}
