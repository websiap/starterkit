/** @jsxImportSource react */
// The bar of the chosen lesson: what it is, where it can go, and what else can be done with it.
import { useEffect, useImperativeHandle, useState, type Ref } from 'react'
import { Lock, LockOpen, LogOut, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { blockName, held, spotText, type Place } from '../../board'
import { moveText, why, whyText, type Timetable } from '../../rules'
import { useLinks } from '../links'
import { timeText, type Label } from './labels'
import { Swatch } from './Tile'

export type Tell = (s: number) => void
type Props = {
  timetable: Timetable; b: number; label: Label; places: Place[]
  /** The refused place that was asked for. */
  asked: Place | null
  /** Says what is known of a place while the mouse or keyboard is on it, without drawing the board again. */
  tell: Ref<Tell>
  onSeek: (kind: Place['kind']) => void; onForce: () => void; onLock: () => void; onOut: () => void; onCancel: () => void
}

export function Chosen({ timetable, b, label, places, asked, tell, onSeek, onForce, onLock, onOut, onCancel }: Props) {
  const links = useLinks(), [over, setOver] = useState<number | null>(null), placed = timetable.at[b]! >= 0, stays = held(timetable, b)
  useImperativeHandle(tell, () => setOver, [])
  useEffect(() => setOver(null), [b, timetable])
  const place = asked ?? places.find(({ s }) => s === over), count = (kind: Place['kind']) => places.filter(place => place.kind === kind).length
  const unplacedText = () => { const reason = why(timetable, b); return `${whyText(timetable.model, b, reason)} ${moveText(timetable.model, b, reason)}` }
  const text = place ? `${spotText(timetable, b, place.s)}: ${place.text}` : stays === 'locked' ? 'Pelajaran ini dikunci.' : stays ? `Waktu pelajaran ini ditetapkan ${label.fixed}.` : placed ? `${timeText(timetable, b)}. Pilih tempat baru.` : unplacedText()
  return <section aria-label="Pelajaran yang dipilih" className="sticky bottom-0 z-20 -mx-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-t-xl border bg-popover p-3 shadow-lg">
    <div className="min-w-0 flex-1 basis-64"><p className="truncate font-medium">{blockName(timetable, b)} <span className="font-normal text-muted-foreground">{timetable.model.blocks[b]!.length} jam, {label.teachers}</span></p>
      <p role="status" className="line-clamp-3 text-sm">{text}{stays === 'fixed' && <> <Link className="text-primary underline underline-offset-2" to={links.step('mapel')}>Ubah di Mapel</Link></>}</p></div>
    {!stays && <p className="flex flex-wrap gap-3 text-xs">{([['free', 'kosong'], ['swap', 'bisa ditukar']] as const).map(([kind, text]) => <button key={kind} type="button" disabled={!count(kind)} title="Ke tempat berikutnya" className="flex items-center gap-1 underline-offset-2 not-disabled:underline" onClick={() => onSeek(kind)}><Swatch kind={kind} />{count(kind)} {text}</button>)}<span className="flex items-center gap-1"><Swatch kind="no" />tidak bisa</span></p>}
    <div className="flex flex-wrap gap-2">
      {asked && asked.out.length > 0 && <Button size="sm" className="h-auto min-h-8 py-1 text-left whitespace-normal" onClick={onForce}>Keluarkan {asked.out.length === 1 ? blockName(timetable, asked.out[0]!) : `${asked.out.length} pertemuan`}, taruh di sini</Button>}
      {placed && stays !== 'fixed' && <Button variant="outline" size="sm" onClick={onLock}>{stays ? <><LockOpen />Buka kunci</> : <><Lock />Kunci</>}</Button>}
      {placed && !stays && <Button variant="outline" size="sm" onClick={onOut}><LogOut />Keluarkan</Button>}
      <Button variant="ghost" size="sm" onClick={onCancel}><X />Batal</Button></div>
  </section>
}
