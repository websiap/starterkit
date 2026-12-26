/** @jsxImportSource react */
// Beri Ulasan on the invoice page: one row per product, with the buyer's review or the form to write one.
import { useState } from 'react'
import { Loader2, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { HIDDEN_NAME, REVIEW_LIMITS, type OrderReview } from '../review'
import type { InvoiceIsland } from './InvoiceActions'

type Written = NonNullable<OrderReview['review']>
const RATINGS = [1, 2, 3, 4, 5]

export const ReviewForms = ({ data }: { data: InvoiceIsland }) =>
  <ul className="divide-y">{data.reviews.map((item) => <li key={item.code} className="p-4"><Product data={data} item={item} /></li>)}</ul>

function Product({ data, item }: { data: InvoiceIsland; item: OrderReview }) {
  const [review, setReview] = useState(item.review)
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>(item.review ? 'view' : 'edit')
  const [busy, setBusy] = useState(false)

  async function send(method: 'PUT' | 'DELETE', body: object): Promise<Record<string, string> | null> {
    setBusy(true)
    try {
      const response = await fetch(`/api/shopkit/invoice/${encodeURIComponent(data.number)}/review`, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: data.secret, product: item.code, ...body }),
      })
      if (response.ok) return null
      const answer = await response.json().catch(() => ({})) as { error?: string; errors?: Record<string, string> }
      if (!answer.errors) toast.error(answer.error ?? 'Ulasan gagal disimpan.')
      return answer.errors ?? {}
    } catch { toast.error('Tidak ada koneksi. Coba lagi.'); return {} } finally { setBusy(false) }
  }
  async function save(input: Pick<Written, 'rating' | 'body' | 'name'>) {
    const errors = await send('PUT', input)
    if (errors) return errors
    setReview({ ...input, body: input.body.trim(), name: input.name.trim(), hidden: review?.hidden ?? false, reply: review?.reply ?? '' })
    setMode('view'); toast.success(review?.hidden ? 'Ulasan tersimpan.' : 'Terima kasih, ulasanmu sudah tampil.')
    return null
  }
  async function remove() {
    if (await send('DELETE', {})) return
    setReview(null); setMode('edit'); toast.success('Ulasan dihapus.')
  }

  return <div className="flex gap-3">
    <span className="size-14 shrink-0 overflow-hidden rounded-md border bg-muted">{item.image && <img src={`/media/${item.image}`} alt="" className="size-full object-cover" />}</span>
    <div className="min-w-0 flex-1 space-y-2">
      <p className="text-sm font-medium">{item.name}</p>
      {mode === 'edit' || !review
        ? <Form code={item.code} review={review} firstName={data.name.trim().split(/\s+/)[0] ?? ''} busy={busy} onSave={save} onCancel={review ? () => setMode('view') : null} />
        : <>
          {review.hidden && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">Ulasanmu disembunyikan toko.</p>}
          <p className="flex flex-wrap items-center gap-x-2 text-sm"><Stars rating={review.rating} /><span className="text-muted-foreground">Tampil sebagai {review.name || HIDDEN_NAME}</span></p>
          {review.body && <p className="whitespace-pre-line break-words text-sm">{review.body}</p>}
          {review.reply && <div className="rounded-lg bg-muted px-3 py-2 text-sm"><p className="font-medium">Balasan toko</p><p className="whitespace-pre-line break-words">{review.reply}</p></div>}
          {mode === 'view'
            ? <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setMode('edit')}>Ubah</Button><Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setMode('delete')}>Hapus</Button></div>
            : <div className="flex flex-wrap items-center gap-2 text-sm"><span className="w-full">Hapus ulasan ini?</span>
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>{busy && <Loader2 className="animate-spin" />}Ya, Hapus</Button><Button size="sm" variant="ghost" onClick={() => setMode('view')}>Tidak</Button></div>}
        </>}
    </div>
  </div>
}

const Stars = ({ rating }: { rating: number }) => <span role="img" aria-label={`${rating} dari 5 bintang`} className="inline-flex gap-0.5">
  {RATINGS.map((n) => <Star key={n} aria-hidden className={cn('size-4', n <= rating ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground/40')} />)}</span>

function Form({ code, review, firstName, busy, onSave, onCancel }: {
  code: string; review: Written | null; firstName: string; busy: boolean
  onSave: (input: Pick<Written, 'rating' | 'body' | 'name'>) => Promise<Record<string, string> | null>; onCancel: (() => void) | null
}) {
  const [rating, setRating] = useState(review?.rating ?? 0)
  const [body, setBody] = useState(review?.body ?? '')
  const [name, setName] = useState(review?.name || firstName.slice(0, REVIEW_LIMITS.name))
  const [hideName, setHideName] = useState(review?.name === '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const id = (field: string) => `${code}-${field}`
  const problem = (field: string) => errors[field] && <p id={id(`${field}-error`)} role="alert" className="text-xs text-destructive">{errors[field]}</p>
  const invalid = (field: string) => (errors[field] ? { 'aria-invalid': true, 'aria-describedby': id(`${field}-error`) } : {})

  async function submit() {
    setErrors(await onSave({ rating, body, name: hideName ? '' : name }) ?? {})
  }
  return <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <fieldset {...invalid('rating')}>
      <legend className="sr-only">Beri bintang</legend>
      <div className="-ml-1.5 flex">{RATINGS.map((n) => <label key={n} className="cursor-pointer rounded-md p-1.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
        <input type="radio" name={id('rating')} value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only" aria-label={`${n} bintang`} />
        <Star aria-hidden className={cn('size-7', n <= rating ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground/50')} />
      </label>)}</div>
      {problem('rating')}
    </fieldset>
    {(rating > 0 || review) && <>
      <div className="space-y-1.5">
        <Label htmlFor={id('body')}>Ulasan <span className="font-normal text-muted-foreground">(boleh kosong)</span></Label>
        <Textarea id={id('body')} rows={3} maxLength={REVIEW_LIMITS.body} value={body} onChange={(event) => setBody(event.target.value)} {...invalid('body')} />
        {problem('body')}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id('name')}>Nama tampilan</Label>
        <Input id={id('name')} maxLength={REVIEW_LIMITS.name} value={hideName ? HIDDEN_NAME : name} disabled={hideName} onChange={(event) => setName(event.target.value)} className="sm:max-w-xs" {...invalid('name')} />
        {problem('name')}
        <div className="flex items-center gap-2 pt-1"><Checkbox id={id('hide')} checked={hideName} onCheckedChange={(checked) => setHideName(checked === true)} /><Label htmlFor={id('hide')} className="font-normal">Sembunyikan nama</Label></div>
      </div>
      <p className="text-xs text-muted-foreground">Ulasan tampil di halaman produk dan bisa dibaca siapa saja.</p>
    </>}
    {(rating > 0 || review) && <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{review ? 'Simpan' : 'Kirim Ulasan'}</Button>
      {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Batal</Button>}
    </div>}
  </form>
}
