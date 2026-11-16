/** @jsxImportSource react */
import { useEffect, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { LANGUAGES, type Language } from '@/features/gb/guide/snippets'
import { cn } from '@/ui/utils'

const KEY = 'qris-bridge:code-language'
const listeners = new Set<(language: Language) => void>()

/** The language last picked anywhere in the dashboard, shared by every CodeTabs on screen. */
function useLanguage(available: Language[]) {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY) as Language | null
    return saved && available.includes(saved) ? saved : available[0]!
  })
  useEffect(() => {
    const listener = (next: Language) => { if (available.includes(next)) setLanguage(next) }
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, [available])
  const choose = (next: Language) => {
    try { localStorage.setItem(KEY, next) } catch { /* private mode */ }
    for (const listener of listeners) listener(next)
  }
  return [available.includes(language) ? language : available[0]!, choose] as const
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) }
    catch { toast.error('Gagal menyalin. Pilih teksnya lalu salin manual.') }
  }
  return <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-zinc-300 hover:bg-white/10 hover:text-white" aria-label="Salin kode">
    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? 'Tersalin' : 'Salin'}
  </button>
}

/** Code in several languages with tabs and a copy button. `code` returns the snippet for a language. */
export function CodeTabs({ code, languages = LANGUAGES.map((l) => l.id), title }: { code: (language: Language) => string; languages?: Language[]; title?: string }) {
  const [language, choose] = useLanguage(languages)
  const text = code(language)
  return <div className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-100">
    <div className="flex items-center gap-1 border-b border-zinc-800 px-2 py-1">
      {title && <span className="mr-2 truncate px-1 text-xs text-zinc-400">{title}</span>}
      <div role="tablist" aria-label="Bahasa" className="flex gap-1">
        {LANGUAGES.filter((l) => languages.includes(l.id)).map((l) => <button key={l.id} type="button" role="tab" aria-selected={l.id === language} onClick={() => choose(l.id)}
          className={cn('rounded px-2 py-1 text-xs', l.id === language ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-white')}>{l.label}</button>)}
      </div>
      <span className="flex-1" />
      <CopyButton text={text} />
    </div>
    <pre className="max-h-96 overflow-auto p-3 text-xs leading-relaxed"><code>{text}</code></pre>
  </div>
}

/** A collapsed "how to" panel: a short summary line that opens to the explanation and code. */
export function HowTo({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return <details className="group rounded-lg border bg-muted/20" open={defaultOpen}>
    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
      <ChevronDown className="size-4 transition-transform group-open:rotate-180" />{title}
    </summary>
    <div className="grid gap-3 border-t px-4 py-4 text-sm">{children}</div>
  </details>
}
