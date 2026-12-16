/** @jsxImportSource react */
// A card as boards and lists show it, and the small pieces it is made of (label chips, the due badge, counts).
import type { HTMLAttributes, Ref } from 'react'
import { CheckSquare, Lock, MessageSquare, Paperclip } from 'lucide-react'
import { cn } from '@/ui/utils'
import type { CardSummary, Label } from '../../contract-tasks'
import { dueState, shortDue } from '../format'
import { PersonAvatar } from '../people'
import { LABEL_STYLES } from '../styles'
import { fileUrl } from '../tasks'

export function LabelChip({ label, className }: { label: Label; className?: string }) {
  return <span className={cn('inline-flex max-w-full items-center truncate rounded px-1.5 py-0.5 text-[11px] font-medium', LABEL_STYLES[label.color], className)}>{label.name}</span>
}

const DUE_STYLES = {
  overdue: 'bg-destructive/10 text-destructive',
  today: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  soon: 'text-foreground',
  later: 'text-muted-foreground',
  none: '',
}

/** The due date of a card: color only when it is late or due today; a finished card shows it plainly. */
export function DueBadge({ dueAt, open, timeZone, className }: { dueAt: number | null; open: boolean; timeZone: string; className?: string }) {
  if (dueAt === null) return null
  const state = open ? dueState(dueAt, timeZone) : 'later'
  return <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium', DUE_STYLES[state], className)}
    title={state === 'overdue' ? 'Terlambat' : undefined}>
    {state === 'overdue' ? 'Terlambat · ' : ''}{shortDue(dueAt, timeZone)}
  </span>
}

export type People = Map<number, string>

export function Avatars({ ids, people, max = 3 }: { ids: number[]; people: People; max?: number }) {
  if (!ids.length) return null
  return <span className="flex -space-x-1.5">
    {ids.slice(0, max).map(id => <PersonAvatar key={id} id={id} name={people.get(id) ?? 'Mantan anggota'} className="size-6 ring-2 ring-card" />)}
    {ids.length > max && <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] ring-2 ring-card">+{ids.length - max}</span>}
  </span>
}

/** The counters under a card's name. */
export function CardMeta({ card, people, timeZone }: { card: CardSummary; people: People; timeZone: string }) {
  const { total, completed } = card.checklist
  return <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
    <DueBadge dueAt={card.dueAt} open={card.completeType === 'todo'} timeZone={timeZone} />
    {card.secret && <Lock className="size-3.5" aria-label="Rahasia" />}
    {total > 0 && <span className={cn('flex items-center gap-1', completed === total && 'text-success')}><CheckSquare className="size-3.5" />{completed}/{total}</span>}
    {card.comments > 0 && <span className="flex items-center gap-1"><MessageSquare className="size-3.5" />{card.comments}</span>}
    {card.attachments > 0 && <span className="flex items-center gap-1"><Paperclip className="size-3.5" />{card.attachments}</span>}
    <span className="ml-auto"><Avatars ids={card.members} people={people} /></span>
  </div>
}

/** A card on the board. `selected`: its sheet is open. */
export function CardTile({ card, labels, people, timeZone, selected = false, dragging = false, ref, className, ...props }: {
  card: CardSummary
  labels: Map<number, Label>
  people: People
  timeZone: string
  selected?: boolean
  dragging?: boolean
  ref?: Ref<HTMLDivElement>
} & HTMLAttributes<HTMLDivElement>) {
  const cardLabels = card.labels.map(id => labels.get(id)).filter((label): label is Label => !!label)
  return <div ref={ref} {...props} data-card-id={card.id} className={cn('group cursor-pointer overflow-hidden rounded-lg border bg-card text-left shadow-xs transition-shadow hover:border-primary/40 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring',
    selected && 'border-primary ring-1 ring-primary', dragging && 'opacity-40', className)}>
    {card.cover !== null && <img src={fileUrl(card.cover)} alt="" loading="lazy" className="h-28 w-full object-cover" />}
    <div className="space-y-1.5 p-2.5">
      {cardLabels.length > 0 && <div className="flex flex-wrap gap-1">{cardLabels.map(label => <LabelChip key={label.id} label={label} />)}</div>}
      <p className={cn('text-sm leading-snug font-medium break-words', card.completeType === 'done' && 'text-muted-foreground line-through decoration-muted-foreground/50')}>{card.name}</p>
      <CardMeta card={card} people={people} timeZone={timeZone} />
    </div>
  </div>
}
