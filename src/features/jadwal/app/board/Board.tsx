/** @jsxImportSource react */
// The board of one draft. Choosing a lesson and then a place is the one way that works everywhere; dragging with a
// mouse does the same two steps.
import { useEffect, useEffectEvent, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Check, Loader2, Lock, Redo2, Undo2 } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { useIsMobile } from '@/ui/use-mobile'
import { cn } from '@/ui/utils'
import { blockName, held, lock, placesFor, spotText, take, without, type Place } from '../../board'
import { statusOf, unplaced } from '../../check'
import type { Draft, DraftInfo } from '../../contract'
import { byId, draftsOf } from '../../data'
import { compile, conflicts, open, refusalText, type Placement } from '../../rules'
import { SELECT } from '../bits'
import { Terms } from '../guide/Terms'
import { useLinks } from '../links'
import { useSchool } from '../school'
import { belongs, Calendar, type Kind } from './Calendar'
import { Chosen, type Tell } from './Chosen'
import { useEditor } from './editor'
import { Everything } from './Everything'
import { numberAt, useArrows, useDrag } from './hands'
import { fullText, labelsOf, timeText } from './labels'
import { LockDialog } from './LockDialog'
import { Recap } from './Recap'
import { Tile } from './Tile'

type View = 'all' | Kind | 'recap'
const VIEWS: [View, string, string][] = [['all', 'semua', 'Semua'], ['class', 'kelas', 'Kelas'], ['teacher', 'guru', 'Guru'], ['room', 'ruang', 'Ruang'], ['recap', 'rekap', 'Rekap guru']]
const say = (text: string) => toast.success(text, { id: 'papan' })

export function Board({ info, first, reload }: { info: DraftInfo; first: Draft; reload: () => void }) {
  const { state } = useSchool(), editor = useEditor(info, first, reload), { placements, put, undo, redo } = editor
  const [params, setParams] = useSearchParams(), links = useLinks(), phone = useIsMobile()
  const model = useMemo(() => compile(state), [state]), labels = useMemo(() => labelsOf(state, model), [state, model]), timetable = useMemo(() => open(model, placements), [model, placements])
  const clashes = useMemo(() => conflicts(timetable), [timetable]), status = useMemo(() => statusOf(state, timetable, clashes), [state, timetable, clashes])
  const problems = useMemo(() => clashes.map(clash => ({ ...clash, text: refusalText(timetable, clash.block, clash, timetable.spotOf(clash.block)!) }))
    .sort((a, b) => { const x = timetable.spotOf(a.block)!, y = timetable.spotOf(b.block)!; return x.day - y.day || x.start - y.start }), [timetable, clashes])
  const bad = useMemo(() => new Map(problems.flatMap(({ block, by, text }): [number, string][] => [[block, text], ...(by >= 0 ? [[by, text] as [number, string]] : [])])), [problems])

  // What is shown.
  const lists = { class: state.classes, teacher: state.teachers, room: state.rooms }
  const wanted = VIEWS.find(([, name]) => name === params.get('lihat'))?.[0] ?? (phone ? 'class' : 'all')
  const view: View = wanted === 'all' || wanted === 'recap' || lists[wanted].length ? wanted : 'all', kind = view === 'all' || view === 'recap' ? null : view
  const who = kind && (byId(lists[kind] as { id: number }[], Number(params.get('pilih'))) ?? lists[kind][0]!).id
  const show = (next: View, id?: number) => setParams(now => { now.set('draf', String(info.id)); now.set('lihat', VIEWS.find(([key]) => key === next)![1]); if (id) now.set('pilih', String(id)); else now.delete('pilih'); return now }, { replace: true })

  // The chosen lesson, by its lesson and block, and the refused place that was asked for.
  const [chosen, setChosen] = useState<string | null>(null), [asked, setAsked] = useState<Place | null>(null), [locking, setLocking] = useState(false)
  const keyOf = (b: number) => `${model.lessons[model.blocks[b]!.lesson]!.id} ${model.blocks[b]!.index}`
  const picked = useMemo(() => { const at = chosen === null ? -1 : model.blocks.findIndex((_, b) => keyOf(b) === chosen); return at < 0 || view === 'recap' ? null : at }, [chosen, model, view])
  const places = useMemo(() => (picked === null ? [] : placesFor(timetable, picked)), [timetable, picked])
  const cancel = () => { setChosen(null); setAsked(null) }
  function pick(b: number) {
    setChosen(keyOf(b)); setAsked(null)
    // A lesson chosen in the tray or the list of conflicts can belong to another class than the one shown.
    if (kind && !belongs(labels[b]!, kind, who!)) { const own = kind === 'teacher' ? labels[b]!.teacherIds[0] : kind === 'room' ? labels[b]!.roomIds[0] : undefined; show(own ? kind : 'class', own ?? labels[b]!.classIds[0]) }
  }

  // Changes. Afterwards the keyboard goes on from the lesson that moved.
  const area = useRef<HTMLDivElement>(null), focus = useRef<number | null>(null)
  useEffect(() => { if (focus.current === null) return; area.current?.querySelector<HTMLElement>(`[data-b="${focus.current}"]`)?.focus({ preventScroll: true }); focus.current = null })
  function apply(next: Placement[], text: string, b: number | null = null) { put(next); cancel(); focus.current = b; say(text) }
  function drop(s: number, dragged = false) {
    const place = places.find(place => place.s === s), b = picked
    if (!place || b === null) return
    const where = spotText(timetable, b, s), name = blockName(timetable, b)
    if (place.kind === 'free') return apply(take(timetable, place), `${name} pindah ke ${where}.`, b)
    if (place.kind === 'swap') return apply(take(timetable, place), `${name} dan ${blockName(timetable, place.puts[1]!.b)} bertukar tempat.`, b)
    if (dragged && !place.out.length) { cancel(); toast.error(`${where}: ${place.text}`, { id: 'papan' }); return }
    setAsked(place)
  }
  const force = () => { if (asked && picked !== null) apply(take(timetable, asked), `${asked.out.length} pertemuan dikeluarkan ke daftar yang belum mendapat tempat.`, picked) }
  const back = (go: (() => void) | null, text: string) => { if (go) { go(); cancel(); say(text) } }

  const bar = useRef<Tell>(null), tell = (s: number | null) => { if (s !== null) bar.current?.(s) }
  const dragging = useDrag(area, {
    pick, over: tell,
    drop(s) {
      if (s !== null) return drop(s, true)
      const stays = picked !== null && held(timetable, picked)
      if (stays) toast.error(stays === 'locked' ? 'Pelajaran ini dikunci.' : 'Waktu pelajaran ini sudah ditetapkan.', { id: 'papan' })
      cancel()
    },
  })
  function click(event: MouseEvent) {
    if (dragging.current) return
    const s = numberAt(event.target, 's'), b = numberAt(event.target, 'b')
    if (s !== null) drop(s)
    else if (b !== null && b === picked) cancel()
    else if (b !== null) {
      pick(b)
      // From the tray with the keyboard: on to the places.
      if (event.detail === 0 && timetable.at[b]! < 0) requestAnimationFrame(() => seek('free'))
    }
  }

  const sought = useRef(-1)
  /** Goes to the next place of this kind; the bar says where it is. */
  function seek(which: Place['kind']) {
    const all = area.current?.querySelectorAll<HTMLElement>(`[data-kind=${which}]`)
    if (!all?.length) return
    const item = all[++sought.current % all.length]!
    item.scrollIntoView({ block: 'nearest', inline: 'center' })
    item.focus({ preventScroll: true })
  }

  const key = useEffectEvent((event: KeyboardEvent) => {
    if (locking || (event.target instanceof Element && event.target.closest('input, textarea, [role=dialog], [role=alertdialog]'))) return
    const letter = event.key.toLowerCase(), command = event.ctrlKey || event.metaKey
    if (event.key === 'Escape' && picked !== null) { focus.current = picked; cancel() }
    else if (command && letter === 'z' && !event.shiftKey) { event.preventDefault(); back(undo, 'Dibatalkan.') }
    else if (command && (letter === 'y' || (letter === 'z' && event.shiftKey))) { event.preventDefault(); back(redo, 'Diulangi.') }
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => key(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  const tray = unplaced(timetable), board = useArrows<HTMLDivElement>(), shelf = useArrows<HTMLDivElement>(), views = { timetable, labels, bad, picked, places }
  return <div ref={area} className="space-y-3" onClick={click} onMouseOver={event => tell(numberAt(event.target, 's'))} onFocus={event => tell(numberAt(event.target, 's'))}>
    <h1 className="sr-only">Papan</h1>
    <Tabs value={view} onValueChange={next => show(next as View)} className="gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Draf" className={`${SELECT} w-full bg-card font-medium sm:w-44`} value={info.id} onChange={event => setParams(now => { now.set('draf', event.target.value); return now })}>{draftsOf(state).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
        <TabsList className="max-w-full justify-start overflow-x-auto max-sm:w-full">{VIEWS.map(([id, , label]) => <TabsTrigger key={id} value={id} className="px-2" disabled={id !== 'all' && id !== 'recap' && !lists[id].length}>{label}</TabsTrigger>)}</TabsList>
        {kind && <select aria-label="Yang ditampilkan" className={`${SELECT} w-full bg-card sm:w-48`} value={who!} onChange={event => show(view, Number(event.target.value))}>{lists[kind].map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}
        <div className="flex w-full items-center gap-1 sm:ml-auto sm:w-auto">
          <span role="status" className="mr-auto flex items-center gap-1.5 text-sm text-muted-foreground sm:mr-2">{editor.saving ? <><Loader2 className="size-3.5 animate-spin" />Menyimpan…</> : editor.dirty ? 'Belum tersimpan' : <><Check className="size-3.5" />Tersimpan</>}</span>
          <Button variant="ghost" size="icon" aria-label="Urungkan" title="Urungkan (Ctrl+Z)" disabled={!undo} onClick={() => back(undo, 'Dibatalkan.')}><Undo2 /></Button>
          <Button variant="ghost" size="icon" aria-label="Ulangi" title="Ulangi (Ctrl+Y)" disabled={!redo} onClick={() => back(redo, 'Diulangi.')}><Redo2 /></Button>
          <Button variant="outline" aria-label="Kunci banyak pelajaran" onClick={() => setLocking(true)}><Lock />Kunci</Button>
          {state.terms.length > 1 && <Terms />}
        </div>
      </div>
      {editor.problem && <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-3"><p className="flex-1 basis-60">{editor.stale ? editor.problem : `Perubahan belum tersimpan. ${editor.problem}`}</p>{editor.stale ? <Button variant="outline" size="sm" onClick={reload}>Muat ulang</Button> : <Button variant="outline" size="sm" disabled={editor.saving} onClick={editor.save}>Simpan lagi</Button>}</AlertDescription></Alert>}
      <Conflicts items={problems.map(({ block, text }) => ({ b: block, where: `${timeText(timetable, block)}, ${blockName(timetable, block)}`, text }))} onPick={b => { if (view === 'recap') show('class', labels[b]!.classIds[0]); pick(b) }} />
      {view !== 'recap' && <section aria-label="Yang belum selesai" className="rounded-xl border bg-card px-3 py-2">
        <p className="flex flex-wrap items-center gap-x-3 text-sm"><span className={cn('font-medium', status.clashes ? 'text-destructive' : status.complete && 'text-success')}>{status.text}</span>{status.noTeacher > 0 && <Link className="text-primary underline underline-offset-2" to={links.step('tugas')}>Bagi tugas</Link>}<span className="text-xs text-muted-foreground tabular-nums">Jam kosong: kelas {status.classGaps}, guru {status.teacherGaps}</span></p>
        {tray.length > 0 && <div {...shelf} className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto p-1">{tray.map(b => { const label = labels[b]!, { length, fixed } = model.blocks[b]!; return <Tile key={b} b={b} hue={label.hue} text={fullText(timetable, label, b)} problem="" top={`${label.code} · ${length} jam`} under={label.missing ? `${label.classes} · tanpa guru` : label.classes} picked={picked === b} locked={false} fixed={fixed !== null} missing={label.missing} w="92px" h="38px" /> })}</div>}
      </section>}
      {view !== 'recap' && <About key={info.id} area={area} text={b => (labels[b] ? fullText(timetable, labels[b], b) : '')} />}
      <TabsContent value={view} tabIndex={-1}><div {...board}>
        {view === 'all' ? <Everything {...views} onClass={id => show('class', id)} /> : kind ? <Calendar {...views} kind={kind} id={who!} /> : <Recap timetable={timetable} onTeacher={id => show('teacher', id)} />}
      </div></TabsContent>
    </Tabs>
    {picked !== null && <Chosen timetable={timetable} b={picked} label={labels[picked]!} places={places} asked={asked} tell={bar} onSeek={seek} onForce={force} onCancel={cancel}
      onLock={() => { const locked = !timetable.pinned[picked]; put(lock(timetable, [picked], locked)); setAsked(null); say(locked ? 'Dikunci.' : 'Kunci dibuka.') }} onOut={() => apply(without(timetable, picked), `${blockName(timetable, picked)} dikeluarkan dari jadwal.`)} />}
    {locking && <LockDialog timetable={timetable} labels={labels} onClose={() => setLocking(false)} onLock={(blocks, locked) => { setLocking(false); apply(lock(timetable, blocks, locked), `${blocks.length} pertemuan ${locked ? 'dikunci' : 'dibuka kuncinya'}.`) }} />}
  </div>
}

const SHOWN = 4
function Conflicts({ items, onPick }: { items: { b: number; where: string; text: string }[]; onPick: (b: number) => void }) {
  const [all, setAll] = useState(false)
  if (!items.length) return null
  return <section aria-label="Bentrok" className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"><p className="font-medium text-destructive">Pelajaran yang bentrok ({items.length})</p>
    <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto">{items.slice(0, all ? undefined : SHOWN).map(({ b, where, text }, i) => <li key={i} className="flex flex-wrap items-baseline gap-x-2"><span>{where}: {text}</span><button type="button" className="text-primary underline underline-offset-2" onClick={() => onPick(b)}>Pindahkan</button></li>)}</ul>
    {!all && items.length > SHOWN && <button type="button" className="mt-1 font-medium hover:underline" onClick={() => setAll(true)}>Tampilkan {items.length - SHOWN} lainnya</button>}</section>
}

/** The lesson under the mouse or the keyboard, in full. It listens by itself, so pointing at cards does not draw the board again. */
function About({ area, text }: { area: React.RefObject<HTMLElement | null>; text: (b: number) => string }) {
  const [b, setB] = useState<number | null>(null)
  useEffect(() => {
    const box = area.current, point = (event: Event) => { const at = numberAt(event.target, 'b'); if (at !== null) setB(at) }
    box?.addEventListener('mouseover', point)
    box?.addEventListener('focusin', point)
    return () => { box?.removeEventListener('mouseover', point); box?.removeEventListener('focusin', point) }
  }, [area])
  return <p className="truncate px-1 text-sm text-muted-foreground max-sm:hidden">{b === null ? 'Arahkan ke pelajaran untuk melihat keterangan lengkapnya.' : <span className="text-foreground">{text(b)}</span>}</p>
}
