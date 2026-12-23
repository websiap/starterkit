/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'
import { addMonths, monthName, rupiah } from '../contract'

// Small pieces shared by the plugin's pages.

export function Field({ label, htmlFor, hint, error, className, children }: { label: ReactNode; htmlFor?: string; hint?: ReactNode; error?: string; className?: string; children: ReactNode }) {
  return <div className={cn('space-y-2', className)}>
    <Label htmlFor={htmlFor}>{label}</Label>
    {children}
    {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
}

/** A native select: a phone shows its own picker. */
export const NativeSelect = ({ className, ...props }: React.ComponentProps<'select'>) =>
  <select {...props} className={cn('h-9 w-full rounded-md border border-input bg-background px-3 text-base shadow-xs disabled:opacity-50 md:text-sm', className)} />

export const Money = ({ value, className }: { value: number; className?: string }) => <span className={cn('whitespace-nowrap tabular-nums', className)}>{rupiah(value)}</span>

export const ErrorBox = ({ message }: { message?: string | null }) => message ? <Alert variant="destructive" role="alert"><AlertDescription>{message}</AlertDescription></Alert> : null

/** Loads `url` and hands its data to `children`; a skeleton while loading, the message when it fails. */
export function Load<T>({ url, children }: { url: string; children: (data: T) => ReactNode }) {
  const { data, error } = useQuery<T>({ queryKey: [url] })
  if (data !== undefined) return <>{children(data)}</>
  return error ? <ErrorBox message={error.message} /> : <Skeleton className="h-48 w-full" />
}

/** A titled box on a page. */
export function Section({ title, description, actions, children, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cn('rounded-lg border bg-card', className)}>
    <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
      <div className="min-w-0"><h2 className="font-semibold">{title}</h2>{description && <p className="text-sm text-muted-foreground">{description}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
    <div className="p-4">{children}</div>
  </section>
}

/** A line of a list: text at the left, a value or buttons at the right. */
export function Line({ title, note, children }: { title: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return <li className="flex items-center justify-between gap-3 py-2.5">
    <div className="min-w-0"><div className="break-words text-sm font-medium">{title}</div>{note && <div className="break-words text-xs text-muted-foreground">{note}</div>}</div>
    <div className="flex shrink-0 items-center gap-2 text-sm">{children}</div>
  </li>
}
export const Lines = ({ children, empty, count }: { children: ReactNode; empty: string; count: number }) =>
  count ? <ul className="-my-2.5 divide-y">{children}</ul> : <p className="text-sm text-muted-foreground">{empty}</p>

export const linkUrl = (token: string) => `${location.origin}/w/${token}`
export const waLink = (phone: string, message: string) => `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
export const openWa = (phone: string, message: string) => window.open(waLink(phone, message), '_blank', 'noopener')

/** Picks one of the last three years' months. With `all`, also every month at once (`semua`). */
export function MonthSelect({ value, onChange, today, all = false, className }: { value: string; onChange: (value: string) => void; today: string; all?: boolean; className?: string }) {
  const months = Array.from({ length: 36 }, (_, i) => addMonths(today.slice(0, 7), -i))
  return <NativeSelect aria-label="Bulan" className={cn('w-44', className)} value={value || months[0]} onChange={event => onChange(event.target.value === months[0] ? '' : event.target.value)}>
    {(months.includes(value) || !value || value === 'semua' ? months : [value, ...months]).map(month => <option key={month} value={month}>{monthName(month)}</option>)}
    {all && <option value="semua">Semua bulan</option>}
  </NativeSelect>
}

/** Opens WhatsApp to pick a chat or a group. */
export const shareWa = (message: string) => window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener')
export const copyText = (value: string, done: string) => void navigator.clipboard.writeText(value).then(() => toast.success(done), () => toast.error('Teks tidak bisa disalin.'))
