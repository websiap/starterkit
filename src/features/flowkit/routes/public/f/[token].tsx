// Public zero-JS SSR form for flows with a `form.submission` trigger at `/f/:token`.
import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import { normalizeFormFields, type PublicFormField } from '@/features/flowkit/apps/forms'

function FormView({
  title,
  description,
  submitLabel,
  fields,
  values = {},
  error,
  successMessage,
}: {
  title: string
  description: string
  submitLabel: string
  fields: PublicFormField[]
  values?: Record<string, string>
  error?: string
  successMessage?: string
}) {
  return (
    <PublicLayout>
      <main class="page" style="max-width:560px;margin:2rem auto;padding:0 1rem">
        <style>{`.flowkit-form-submit{appearance:none;border:0;font-family:inherit;font-size:0.95rem;font-weight:600;line-height:1.2;min-height:44px;padding:12px 20px;cursor:pointer;justify-content:center}.flowkit-form-submit:focus-visible{outline:2px solid var(--accent);outline-offset:3px}`}</style>
        <h1>{title}</h1>
        {description && <p style="color:#555;margin-bottom:1.5rem">{description}</p>}

        {successMessage ? (
          <div style="border:1px solid #bbf7d0;background:#f0fdf4;color:#166534;padding:1rem 1.25rem;border-radius:8px">
            <p style="margin:0;font-weight:600">{successMessage}</p>
          </div>
        ) : (
          <form method="post" style="display:flex;flex-direction:column;gap:1rem">
            {error && (
              <div style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;padding:0.75rem 1rem;border-radius:8px">
                {error}
              </div>
            )}
            {fields.map(field => (
              <label key={field.name} style="display:flex;flex-direction:column;gap:0.35rem;font-size:0.95rem;font-weight:500">
                <span>
                  {field.label}
                  {field.required && <span style="color:#dc2626"> *</span>}
                </span>
                {field.type === 'textarea' ? (
                  <textarea
                    name={field.name}
                    required={field.required}
                    placeholder={field.placeholder}
                    rows={4}
                    style="padding:0.6rem 0.75rem;border:1px solid #cbd5e1;border-radius:6px;font:inherit"
                  >
                    {values[field.name] ?? ''}
                  </textarea>
                ) : (
                  <input
                    type={field.type}
                    name={field.name}
                    required={field.required}
                    placeholder={field.placeholder}
                    value={values[field.name] ?? ''}
                    style="padding:0.6rem 0.75rem;border:1px solid #cbd5e1;border-radius:6px;font:inherit"
                  />
                )}
              </label>
            ))}
            <div>
              <button type="submit" class="button flowkit-form-submit">{submitLabel}</button>
            </div>
          </form>
        )}
      </main>
    </PublicLayout>
  )
}

export const GET: Handler<Env> = async (c) => {
  const token = c.req.param('token')
  if (!token) return c.notFound()
  const form = await database(c.env).flowkitGetPublicForm(token)
  if (!form) return c.notFound()

  const fields = normalizeFormFields(form.fields)
  return c.render(
    <FormView
      title={form.title}
      description={form.description}
      submitLabel={form.submitLabel}
      fields={fields}
    />,
  )
}

export const POST: Handler<Env> = async (c) => {
  const token = c.req.param('token')
  if (!token) return c.notFound()
  const form = await database(c.env).flowkitGetPublicForm(token)
  if (!form) return c.notFound()

  const fields = normalizeFormFields(form.fields)
  const rawBody = await c.req.parseBody()
  const values: Record<string, string> = {}
  const submitted: Record<string, string | number> = {}

  for (const field of fields) {
    const raw = rawBody[field.name]
    const str = typeof raw === 'string' ? raw.trim() : ''
    values[field.name] = str
    if (field.required && !str) {
      c.status(400)
      return c.render(
        <FormView
          title={form.title}
          description={form.description}
          submitLabel={form.submitLabel}
          fields={fields}
          values={values}
          error={`Field “${field.label}” wajib diisi.`}
        />,
      )
    }
    if (field.type === 'number' && str !== '') {
      const n = Number(str)
      if (!Number.isFinite(n)) {
        c.status(400)
        return c.render(
          <FormView
            title={form.title}
            description={form.description}
            submitLabel={form.submitLabel}
            fields={fields}
            values={values}
            error={`Field “${field.label}” harus berupa angka.`}
          />,
        )
      }
      submitted[field.name] = n
    } else {
      submitted[field.name] = str
    }
  }

  await database(c.env).flowkitHandleFormSubmit(token, submitted)
  return c.render(
    <FormView
      title={form.title}
      description={form.description}
      submitLabel={form.submitLabel}
      fields={fields}
      successMessage={form.successMessage}
    />,
  )
}
