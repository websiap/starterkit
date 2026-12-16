/** @jsxImportSource react */
import type { ComponentType } from 'react'
import { Link } from 'react-router-dom'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { t } from '@/locale'

export type RowAction = {
  label: string
  icon?: ComponentType
  /** An SPA path, a page outside the SPA (`external`, opened in a new tab), or a handler. */
  to?: string
  external?: boolean
  onSelect?: () => void
  disabled?: boolean
  hidden?: boolean
}

/**
 * The ⋯ menu at the end of a row or card. Destructive actions go in `danger`, shown last under "Zona bahaya";
 * their handlers should ask first (ConfirmDialog).
 */
export function RowActions({ label, actions, danger = [], align = 'end' }: {
  /** Names the record for screen readers: "Aksi untuk Catatan A". */
  label: string
  actions: RowAction[]
  danger?: RowAction[]
  align?: 'start' | 'end'
}) {
  const shown = actions.filter((action) => !action.hidden)
  const dangerous = danger.filter((action) => !action.hidden)
  if (shown.length === 0 && dangerous.length === 0) return null
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={label}><MoreHorizontal /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align={align} className="w-52">
      {shown.map((action) => <Item key={action.label} action={action} />)}
      {dangerous.length > 0 && <>
        {shown.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t('Zona bahaya')}</DropdownMenuLabel>
        {dangerous.map((action) => <Item key={action.label} action={action} destructive />)}
      </>}
    </DropdownMenuContent>
  </DropdownMenu>
}

function Item({ action, destructive = false }: { action: RowAction; destructive?: boolean }) {
  const { label, icon: Icon, to, external, onSelect, disabled } = action
  const content = <>{Icon && <Icon />}{label}</>
  const variant = destructive ? 'destructive' : 'default'
  if (to && external) return <DropdownMenuItem asChild variant={variant} disabled={disabled}><a href={to} target="_blank" rel="noreferrer">{content}</a></DropdownMenuItem>
  if (to) return <DropdownMenuItem asChild variant={variant} disabled={disabled}><Link to={to}>{content}</Link></DropdownMenuItem>
  return <DropdownMenuItem variant={variant} disabled={disabled} onSelect={onSelect}>{content}</DropdownMenuItem>
}
