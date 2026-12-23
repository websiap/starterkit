// A form for people without an account (links.ts): starts a run, or fills in and completes one task. Works without
// JavaScript; Conditional Logic is evaluated on the server when the form is sent.
import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { clientKey } from '@/features/auth/http'
import type { FormFieldWidgetV1, RunFieldValue } from '@/features/alurkerja/contract'
import type { PublicForm } from '@/features/alurkerja/contract-automation'
import { hashToken } from '@/features/alurkerja/crypto'
import { PublicLayout } from '@/public/layout'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

const MAX_BYTES = 256 * 1024
/** Hidden input with the keys of the fields on the page. No field key starts with an underscore. */
const SHOWN = '_shown'

const CSS = `
.form-page{max-width:640px;min-height:60vh;margin:0 auto;padding:48px 0}
.form-page h1{font-size:clamp(26px,5vw,38px);letter-spacing:-1px;line-height:1.25;margin-bottom:12px;overflow-wrap:anywhere}
.form-page>p{color:var(--muted);line-height:1.7;overflow-wrap:anywhere}
.form-page form{display:grid;gap:22px;margin-top:28px}
.form-page .f{display:grid;gap:7px;min-width:0;border:0;margin:0;padding:0}
.form-page .f>label,.form-page legend{font-weight:600;font-size:15px;padding:0;overflow-wrap:anywhere}
.form-page legend{margin-bottom:7px}
.form-page .req{color:#b42318}
.form-page small{color:var(--muted);font-size:13px;line-height:1.5}
.form-page input:not([type=checkbox]),.form-page select,.form-page textarea{width:100%;font:inherit;font-size:16px;color:inherit;background:#fff;border:1px solid #c5cdc4;border-radius:7px;padding:11px 12px}
.form-page textarea{min-height:120px;resize:vertical}
.form-page :is(input,select,textarea,button):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.form-page .c{display:flex;gap:10px;align-items:center;min-height:40px;font-size:15px;overflow-wrap:anywhere}
.form-page .c input{width:18px;height:18px;flex:none;accent-color:var(--accent)}
.form-page button{border:0;cursor:pointer;font:inherit;font-weight:600;min-height:46px;justify-self:start}
.form-page .note{border-radius:8px;padding:14px 16px;margin-top:24px;line-height:1.6;color:inherit}
.form-page .bad{background:#fef3f2;border:1px solid #fecdca}
.form-page .good{background:#ecf6f0;border:1px solid #bfe0cd}
`

const text = (value: RunFieldValue | undefined) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')

function Field({ field, value }: { field: FormFieldWidgetV1; value: RunFieldValue | undefined }) {
  const id = `f-${field.key}`
  const help = field.helpText ? `${id}-help` : undefined
  const common = { id, name: field.key, required: field.required, 'aria-describedby': help }
  const label = <>{field.label}{field.required && <span class="req" aria-hidden="true"> *</span>}</>
  const hint = help && <small id={help}>{field.helpText}</small>
  if (field.type === 'multi_choice') {
    const chosen = Array.isArray(value) ? (value as string[]) : []
    return (
      <fieldset class="f" aria-describedby={help}>
        <legend>{label}</legend>
        {hint}
        {(field.options ?? []).map((option) => (
          <label class="c"><input type="checkbox" name={field.key} value={option} checked={chosen.includes(option)} /><span>{option}</span></label>
        ))}
      </fieldset>
    )
  }
  const types: Partial<Record<FormFieldWidgetV1['type'], string>> = { email: 'email', website: 'url', date: 'date', numbers: 'number' }
  return (
    <div class="f">
      <label for={id}>{label}</label>
      {hint}
      {field.type === 'long_text' ? (
        <textarea {...common} maxlength={20000} placeholder={field.placeholder}>{text(value)}</textarea>
      ) : field.type === 'dropdown' ? (
        <select {...common}>
          <option value="">Pilih…</option>
          {(field.options ?? []).map((option) => <option value={option} selected={option === value}>{option}</option>)}
        </select>
      ) : (
        <input {...common} type={types[field.type] ?? 'text'} step={field.type === 'numbers' ? 'any' : undefined} maxlength={field.type === 'short_text' ? 1000 : undefined}
          placeholder={field.placeholder} value={text(value)} />
      )}
    </div>
  )
}

/** The page is private to whoever got the link: search engines and other sites learn nothing of its address. */
function render(c: Context<Env>, status: ContentfulStatusCode, title: string, body: unknown) {
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  c.header('Referrer-Policy', 'no-referrer')
  c.status(status)
  return c.render(
    <PublicLayout>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <main class="form-page">
        <h1>{title}</h1>
        {body as never}
      </main>
    </PublicLayout>,
  )
}

const formBody = (form: PublicForm, error?: string) => (
  <>
    {form.description && <p>{form.description}</p>}
    {error && <p class="note bad" role="alert">{error}</p>}
    <form method="post">
      <input type="hidden" name={SHOWN} value={form.fields.map((f) => f.key).join(',')} />
      {form.fields.map((field) => <Field field={field} value={form.values[field.key]} />)}
      <button type="submit" class="button">Kirim</button>
    </form>
  </>
)

const gone = (c: Context<Env>) =>
  render(c, 404, 'Tautan tidak berlaku', <p>Tautan ini salah, sudah dicabut, atau sudah kedaluwarsa. Minta tautan baru kepada pengirimnya.</p>)

export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).alurkerjaReadPublicForm(await hashToken(c.req.param('token') ?? ''))
  if (!result) return gone(c)
  if (result.status === 'done') return render(c, 200, result.title, <p class="note good" role="status">Tugas ini sudah selesai. Terima kasih.</p>)
  if (c.req.query('terkirim') !== undefined) {
    return render(c, 200, result.form.title, (
      <>
        <p class="note good" role="status">Terima kasih, jawaban Anda sudah terkirim.</p>
        <p><a href={c.req.path} style="text-decoration:underline">Kirim jawaban lain</a></p>
      </>
    ))
  }
  return render(c, 200, result.form.title, formBody(result.form))
}

export const POST: Handler<Env> = async (c) => {
  // Browsers always say how long a form is.
  const length = Number(c.req.header('Content-Length') ?? Number.NaN)
  if (!(length <= MAX_BYTES)) return render(c, 413, 'Jawaban terlalu panjang', <p>Kembali ke formulir dan ringkas jawaban Anda.</p>)
  const body = await c.req.parseBody({ all: true }).catch(() => ({}) as Record<string, string | File | (string | File)[]>)
  const values: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(body)) {
    const parts = [value].flat().filter((part): part is string => typeof part === 'string')
    values[key] = parts.length === 1 ? parts[0]! : parts
  }
  const result = await database(c.env).alurkerjaSubmitPublicForm(await hashToken(c.req.param('token') ?? ''), {
    from: clientKey(c),
    values,
    shown: String(values[SHOWN] ?? '').split(','),
  })
  if (!result.ok) {
    return result.status === 404 ? gone(c) : render(c, result.status as ContentfulStatusCode, 'Jawaban belum terkirim', <p class="note bad" role="alert">{result.error}</p>)
  }
  if (result.data.status === 'open') return render(c, 400, result.data.form.title, formBody(result.data.form, result.data.error))
  // A reload of the page after this does not send the answers again.
  return c.redirect(`${c.req.path}?terkirim`, 303)
}
