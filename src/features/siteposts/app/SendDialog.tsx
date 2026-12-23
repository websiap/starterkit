/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ChevronDown, Info, LoaderCircle, Send } from 'lucide-react'
import { selectClass } from '@/features/sites/app/format'
import { ARTICLE_LIMITS, ARTICLE_MESSAGES, SEND_AS, type Article, type SendAs, type SendChoice, type SendInput, type SendOptions, type SendTarget } from '@/features/siteposts/article'
import { POST_MESSAGES } from '@/features/siteposts/contract'
import { LOCALE } from '@/locale'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { titleOf } from './ArticlesPage'
import { CategoryPicker } from './CategoryPicker'

// Kirim (SPEC section 15), in two steps: which sites, then what the post becomes on each. The second step reads every chosen
// site's categories and authors; a site that does not answer is shown with the reason and can be left out. Kirim ulang starts at
// the second step, with the sites that failed and their earlier choices.

/** A moment as a site's clock reads it, with the zone's name. */
function siteTime(at: Date, timeZone: string): string {
  try { return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', timeZone }).format(at) } catch { return '' }
}
/** An instant as this computer's clock reads it, for `datetime-local`. */
const toLocal = (iso: string) => { const at = new Date(iso); return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) }
type Changes = Partial<Omit<SendChoice, 'site'>>

export function SendDialog({ article, retry, onClose }: { article: Article; retry: boolean; onClose: () => void }) {
  const path = `/api/articles/${article.id}`
  const { data: targets, error: targetsError } = useQuery<SendTarget[]>({ queryKey: [`${path}/sites`], staleTime: 0, refetchOnWindowFocus: false })
  // Kirim ulang: null until the sites are known, then those that failed and can be reached.
  const [chosen, setChosen] = useState<number[] | null>(retry ? null : [])
  const picked = chosen ?? targets?.filter(target => target.failed && !target.problem).map(target => target.id) ?? []
  const [step, setStep] = useState<1 | 2>(retry ? 2 : 1)
  const [changes, setChanges] = useState<Record<number, Changes>>({})
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const options = useQueries({ queries: picked.map(site => ({ queryKey: [`${path}/sites/${site}`], enabled: step === 2, staleTime: 5 * 60_000, refetchOnWindowFocus: false, retry: false })) })
  const rows = picked.map((site, index) => {
    const { data, error, isFetching, refetch } = options[index]
    const read = data as SendOptions | undefined
    const choice = read && { site, author: read.author, categories: read.categories, as: read.as, ...changes[site] }
    return { site, name: targets?.find(target => target.id === site)?.name ?? '', options: read, choice, error: isFetching ? null : error, refetch }
  })
  const choices = rows.flatMap(row => row.choice ? [row.choice] : [])
  const scheduled = choices.some(choice => choice.as === 'future')
  // The time of a failed send comes back when it is still ahead.
  const earlier = rows.map(row => row.options?.at).find(at => at && Date.parse(at) > Date.now())
  const at = typed ?? (earlier ? toLocal(earlier) : '')
  const moment = at ? new Date(at) : null
  const loading = step === 2 && (retry && !targets && !targetsError || rows.some(row => !row.options && !row.error))
  const refused = rows.filter(row => !row.options && row.error)

  const change = (site: number, next: Changes) => { setError(''); setChanges(all => ({ ...all, [site]: { ...all[site], ...next } })) }
  const leave = (site: number) => setChosen(picked.filter(other => other !== site))

  async function submit() {
    const missing = rows.find(row => row.choice && (!row.choice.author || !row.choice.categories.length))
    if (missing) return setError(`${missing.name}: ${missing.choice!.categories.length ? ARTICLE_MESSAGES.noAuthor : ARTICLE_MESSAGES.noCategory}`)
    if (scheduled && !moment) return setError(ARTICLE_MESSAGES.noTime)
    setBusy(true); setError('')
    try {
      await request(`${path}/send`, 'POST', { sites: choices as SendChoice[], at: scheduled ? moment!.toISOString() : null } satisfies SendInput)
      onClose()
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal. Coba lagi.') } finally { setBusy(false) }
  }

  const free = targets?.filter(target => !target.problem && !target.failed) ?? []
  const all = free.length > 0 && free.length === picked.length
  const same = choices.length > 0 && choices.every(choice => choice.as === choices[0].as) ? choices[0].as : null
  const title = retry ? 'Kirim ulang ke situs yang gagal' : step === 1 ? 'Kirim ke situs mana?' : 'Atur untuk tiap situs'
  const cancel = <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>

  let body: ReactNode
  if (targetsError) body = <p role="alert" className="text-sm text-destructive">{targetsError.message}</p>
  else if (!targets) body = <Loading>Memuat situs…</Loading>
  else if (step === 1) body = !targets.length ? <p className="py-6 text-center text-sm text-muted-foreground">Belum ada situs. Hubungkan situs dulu di halaman Situs.</p> : <>
    <div className="flex items-center justify-between gap-2 text-sm"><span className="text-muted-foreground">{picked.length} situs dipilih</span>
      <Button type="button" variant="ghost" size="sm" disabled={!free.length} onClick={() => setChosen(all ? [] : free.map(target => target.id))}>{all ? 'Batal pilih semua' : 'Pilih semua'}</Button></div>
    <div className="divide-y rounded-lg border">{[...free, ...targets.filter(target => target.problem || target.failed)].map(target => {
      const why = target.failed ? ARTICLE_MESSAGES.alreadyFailed : target.problem
      return <label key={target.id} className={`flex items-start gap-3 p-3 text-sm ${why ? 'opacity-70' : 'cursor-pointer hover:bg-accent/50'}`}>
        <Checkbox className="mt-0.5" checked={picked.includes(target.id)} disabled={!!why} onCheckedChange={(on) => setChosen(on === true ? [...picked, target.id] : picked.filter(id => id !== target.id))} />
        <span className="min-w-0"><span className="block font-medium break-words">{target.name}</span><span className="block text-xs break-words text-muted-foreground">{why ?? target.url?.replace(/^https:\/\//, '')}</span></span>
      </label>
    })}</div>
  </>
  else if (!picked.length) body = <p className="py-6 text-center text-sm text-muted-foreground">{retry ? 'Situs yang gagal belum bisa dikirimi. Cek halaman situsnya dulu.' : 'Tidak ada situs yang tersisa.'}</p>
  else body = <>
    {choices.length > 1 && <div className="space-y-2"><span className="text-sm font-medium">Status di semua situs</span>
      <div role="group" aria-label="Status di semua situs" className="flex w-full gap-1 rounded-lg bg-muted p-1 sm:w-fit">{(Object.keys(SEND_AS) as SendAs[]).map(as =>
        <Button key={as} type="button" size="sm" variant={same === as ? 'outline' : 'ghost'} aria-pressed={same === as} className="flex-1" onClick={() => choices.forEach(choice => change(choice.site, { as }))}>{SEND_AS[as]}</Button>)}</div></div>}
    {scheduled && <div className="grid gap-2"><Label htmlFor="send-at">Tanggal dan jam terbit</Label>
      <Input id="send-at" type="datetime-local" className="sm:w-64" value={at} onChange={(event) => { setTyped(event.target.value.slice(0, 16)); setError('') }} />
      <p className="text-xs text-muted-foreground">Menurut jam komputer ini. Satu waktu untuk semua situs yang dijadwalkan.</p></div>}
    {rows.map(({ site, name, options, choice, error, refetch }) => <section key={site} aria-label={name} className="space-y-3 rounded-lg border p-3 text-sm">
      <p className="font-medium break-words">{name}</p>
      {!options || !choice ? error ? <>
        <p role="alert" className="text-sm break-words text-destructive">{error.message}</p>
        <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Coba lagi</Button><Button type="button" variant="ghost" size="sm" onClick={() => leave(site)}>Jangan kirim ke situs ini</Button></div>
      </> : <Loading>Mengambil kategori dan penulis dari situs…</Loading> : <>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Status</span>
            <select className={`${selectClass} w-full`} value={choice.as} onChange={(event) => change(site, { as: event.target.value as SendAs })}>{Object.entries(SEND_AS).map(([as, label]) => <option key={as} value={as}>{label}</option>)}</select></label>
          <label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Penulis</span>
            <select className={`${selectClass} w-full`} value={choice.author?.id ?? ''} onChange={(event) => change(site, { author: options.authors.find(author => author.id === Number(event.target.value)) ?? null! })}>
              {!choice.author && <option value="">Pilih penulis</option>}
              {options.authors.map(author => <option key={author.id} value={author.id}>{author.name}</option>)}</select></label>
        </div>
        <Categories site={site} chosen={choice.categories} onChange={(categories) => change(site, { categories })} />
        {choice.as === 'future' && moment && <p className="text-xs text-muted-foreground">Jam situs: {siteTime(moment, options.timezone)}</p>}
        {choice.as === 'future' && options.cron_late && <p className="text-xs text-warning">{POST_MESSAGES.cron}</p>}
      </>}
    </section>)}
    {picked.length > 1 && <p className="flex gap-2 rounded-lg border bg-muted/50 p-3 text-sm"><Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />{ARTICLE_MESSAGES.duplicate}</p>}
    {choices.some(choice => choice.as === 'publish') && <p className="text-xs text-muted-foreground">{ARTICLE_MESSAGES.publishNow}</p>}
  </>

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}><DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-2xl">
    <DialogHeader className="border-b p-4 pr-12 text-left"><DialogTitle className="leading-snug">{title}</DialogTitle><DialogDescription className="truncate">{titleOf(article)}</DialogDescription></DialogHeader>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">{body}</div>
    <div className="space-y-3 border-t p-4">
      {error && <p role="alert" className="text-sm break-words text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">{step === 1 ? <>{cancel}<Button type="button" disabled={!picked.length} onClick={() => {
        if (picked.length > ARTICLE_LIMITS.sites) return setError(ARTICLE_MESSAGES.tooManySites)
        setError(''); setStep(2)
      }}>Lanjut<ArrowRight /></Button></> : <>
        {retry ? cancel : <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(''); setStep(1) }}><ArrowLeft />Kembali</Button>}
        <Button type="button" disabled={busy || loading || refused.length > 0 || !choices.length} onClick={() => void submit()}><Send />{busy ? 'Mengirim…' : `Kirim ke ${picked.length} situs`}</Button>
      </>}</div>
    </div>
  </DialogContent></Dialog>
}

const Loading = ({ children }: { children: ReactNode }) => <p role="status" className="flex items-center gap-3 py-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 shrink-0 animate-spin" />{children}</p>

/** The chosen categories; the list to choose from is searched on the site once it is opened. */
function Categories({ site, chosen, onChange }: { site: number; chosen: SendChoice['categories']; onChange: (categories: SendChoice['categories']) => void }) {
  const [open, setOpen] = useState(false)
  return <div className="rounded-md border">
    <button type="button" aria-expanded={open} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => setOpen(!open)}>
      <span className="min-w-0 flex-1 break-words"><span className="text-xs text-muted-foreground">Kategori:</span> {chosen.length ? chosen.map(term => term.name).join(', ') : <span className="text-destructive">pilih minimal satu</span>}</span>
      <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && <div className="border-t p-3"><CategoryPicker siteId={site} chosen={chosen} onToggle={(term, on) => onChange(on ? [...chosen, term] : chosen.filter(other => other.id !== term.id))} /></div>}
  </div>
}
