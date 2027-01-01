/** @jsxImportSource react */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, ChevronsUpDown, Loader2, Plus, X } from 'lucide-react'
import { Popover, PopoverAnchor, PopoverContent } from '@/ui/components/popover'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]'

export type ComboboxOption = {
  value: string
  label: string
  /** Shown on the right of the row in muted text (a code, a balance, a price). */
  hint?: ReactNode
  /** A second line under the label. */
  description?: ReactNode
  /** Rows with the same group are listed under its heading, in the order they come. */
  group?: string
  disabled?: boolean
}

/**
 * A searchable picker. `search(query)` returns the options for what was typed (debounced; called with '' on open),
 * so long lists stay on the server. Typing a letter on the closed field opens it with that letter, which makes it
 * quick to use from the keyboard inside a grid. `onCreate` adds a "+ Buat «text»" row: it gets the typed text,
 * opens whatever form it needs, and resolves with the new option (selected at once) or null.
 */
export function Combobox({ value, onChange, search, placeholder = t('Pilih…'), emptyText = t('Tidak ada yang cocok.'), createLabel = t('Buat'), onCreate, clearable = false, disabled = false, invalid = false, className, id, 'aria-label': ariaLabel, 'aria-describedby': ariaDescribedBy, 'aria-invalid': ariaInvalid, 'aria-required': ariaRequired }: {
  /** The selected option, kept by the caller (it knows the label of what is stored). */
  value: ComboboxOption | null
  onChange: (option: ComboboxOption | null) => void
  search: (query: string) => Promise<ComboboxOption[]>
  placeholder?: string
  emptyText?: ReactNode
  createLabel?: string
  onCreate?: (text: string) => Promise<ComboboxOption | null>
  clearable?: boolean
  disabled?: boolean
  invalid?: boolean
  className?: string
  id?: string
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  'aria-required'?: boolean
}) {
  const listId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<ComboboxOption[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState(0)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!open) return
    let current = true
    setLoading(true)
    const timer = setTimeout(() => {
      search(query.trim()).then(
        (found) => { if (current) { setOptions(found); setFailed(false); setActive(0) } },
        () => { if (current) { setOptions([]); setFailed(true) } },
      ).finally(() => { if (current) setLoading(false) })
    }, query ? 200 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [open, query])

  const canCreate = !!onCreate && query.trim().length > 0
  const rows = options.length + (canCreate ? 1 : 0)

  function show(initial = '') {
    if (disabled) return
    setQuery(initial)
    setOpen(true)
  }

  /** Closes the list and puts focus back on the field, or on the field before or after it (Tab, Shift+Tab). */
  function close(focus: 'self' | 'next' | 'previous' | 'none' = 'self') {
    setOpen(false)
    if (focus === 'none') return
    requestAnimationFrame(() => {
      const field = trigger.current
      if (!field) return
      if (focus === 'self') return field.focus()
      const all = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && !el.hasAttribute('disabled') && el.offsetParent !== null)
      const at = all.indexOf(field)
      ;(all[at + (focus === 'next' ? 1 : -1)] ?? field).focus()
    })
  }

  function pick(option: ComboboxOption, focus: Parameters<typeof close>[0] = 'self') {
    if (option.disabled) return
    onChange(option)
    close(focus)
  }

  async function create() {
    if (!onCreate || creating) return
    setCreating(true)
    try {
      const made = await onCreate(query.trim())
      if (made) { onChange(made); close() }
    } finally { setCreating(false) }
  }

  function choose(index: number) {
    if (index < options.length) pick(options[index]!)
    else if (canCreate) void create()
  }

  function onTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== ' ') {
      event.preventDefault()
      show(event.key)
    } else if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      show()
    } else if ((event.key === 'Backspace' || event.key === 'Delete') && clearable && value) {
      event.preventDefault()
      onChange(null)
    }
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(rows - 1, i + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (event.key === 'Enter') { event.preventDefault(); if (rows) choose(active) }
    else if (event.key === 'Tab') {
      // Tab keeps the highlighted option, like a spreadsheet cell, and moves on to the next field.
      event.preventDefault()
      const direction = event.shiftKey ? 'previous' : 'next'
      if (query.trim() && options[active]) pick(options[active]!, direction)
      else close(direction)
    }
  }

  let lastGroup: string | undefined
  return <Popover open={open} onOpenChange={(next) => next ? show() : close()}>
    <PopoverAnchor asChild>
      <div className={cn('relative', className)}>
        <button ref={trigger} id={id} type="button" role="combobox" aria-expanded={open} aria-controls={listId} aria-label={ariaLabel} aria-describedby={ariaDescribedBy}
          aria-invalid={invalid || ariaInvalid || undefined} aria-required={ariaRequired || undefined} disabled={disabled} onClick={() => open ? close() : show()} onKeyDown={onTriggerKey}
          className={cn(
            'flex h-[var(--control-h,2.25rem)] w-full min-w-0 items-center gap-2 rounded-md border border-input bg-transparent px-3 py-1 text-left text-base shadow-xs transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-input/15',
            'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
            'aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40',
            clearable && value && 'pr-14',
          )}>
          <span className={cn('min-w-0 flex-1 truncate', !value && 'text-muted-foreground')}>{value ? value.label : placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
        {clearable && value && !disabled && <button type="button" aria-label={t('Kosongkan')} tabIndex={-1} onClick={() => onChange(null)}
          className="absolute top-1/2 right-8 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>}
      </div>
    </PopoverAnchor>
    <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0" onOpenAutoFocus={(event) => {
      event.preventDefault()
      searchInput.current?.focus()
    }}>
      <div className="flex items-center gap-2 border-b px-3">
        <input ref={searchInput} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onSearchKey} placeholder={t('Cari…')}
          aria-controls={listId} aria-activedescendant={rows ? `${listId}-${active}` : undefined}
          className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>
      <div id={listId} role="listbox" className="max-h-72 overflow-y-auto p-1">
        {options.map((option, index) => {
          const heading = option.group && option.group !== lastGroup ? option.group : null
          lastGroup = option.group
          return <div key={option.value}>
            {heading && <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{heading}</div>}
            <div id={`${listId}-${index}`} role="option" aria-selected={value?.value === option.value} aria-disabled={option.disabled || undefined}
              onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(option)}
              className={cn('flex cursor-default items-start gap-2 rounded-sm px-2 py-1.5 text-sm', index === active && 'bg-accent text-accent-foreground', option.disabled && 'opacity-50')}>
              <Check className={cn('mt-0.5 size-4 shrink-0', value?.value === option.value ? 'opacity-100' : 'opacity-0')} />
              <div className="min-w-0 flex-1">
                <div className="truncate">{option.label}</div>
                {option.description && <div className="truncate text-xs text-muted-foreground">{option.description}</div>}
              </div>
              {option.hint !== undefined && <div className="shrink-0 text-xs text-muted-foreground tabular-nums">{option.hint}</div>}
            </div>
          </div>
        })}
        {!loading && !options.length && !canCreate && <div className="px-2 py-6 text-center text-sm text-muted-foreground">{failed ? t('Gagal memuat. Coba lagi.') : emptyText}</div>}
        {canCreate && <div id={`${listId}-${options.length}`} role="option" aria-selected={false} onMouseMove={() => setActive(options.length)}
          onMouseDown={(event) => event.preventDefault()} onClick={() => void create()}
          className={cn('flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-primary', active === options.length && 'bg-accent')}>
          {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          <span className="truncate">{createLabel} «{query.trim()}»</span>
        </div>}
      </div>
    </PopoverContent>
  </Popover>
}
