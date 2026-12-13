import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DigitalFile, Product } from './contract'
import { productInput } from './order.sample'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const uploadFile = (text: string, name = 'ebook.pdf', cookie = admin) => {
  const form = new FormData()
  form.append('file', new File([text], name, { type: 'application/pdf' }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/shopkit/digital-files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
const digitalProduct = (files: unknown[], note = '') => productInput(0, {
  name: 'Ebook Resep', trackStock: false, digital: true, digitalFiles: files as DigitalFile[], digitalNote: note, weightRules: [{ opts: [], grams: 0 }],
})

describe('digital products', () => {
  it('stores files privately: never served at /media, staff only', async () => {
    const response = await uploadFile('%PDF isi ebook')
    expect(response.status).toBe(201)
    const file = await response.json<{ key: string; name: string; size: number }>()
    expect(file).toEqual({ key: expect.stringMatching(/^d-[0-9a-f]{32}$/), name: 'ebook.pdf', size: 14 })
    expect(await (await env.FILES.get(file.key))!.text()).toBe('%PDF isi ebook')
    expect((await call(`/media/${file.key}`)).status).toBe(404)
    expect((await uploadFile('')).status).toBe(422)
    expect((await uploadFile('x', 'a.pdf', '')).status).toBe(401)
  })

  it('saves files, links, and a note; needs at least one; deletes a dropped file', async () => {
    const one = await (await uploadFile('satu')).json<{ key: string; name: string; size: number }>()
    const two = await (await uploadFile('dua', 'bonus.zip')).json<{ key: string; name: string; size: number }>()
    const api = '/api/admin/shopkit/products'
    expect(await (await call(api, { method: 'POST', cookie: admin, body: digitalProduct([]) })).json()).toMatchObject({ errors: { digitalFiles: expect.any(String) } })
    expect((await call(api, { method: 'POST', cookie: admin, body: digitalProduct([{ kind: 'link', name: 'X', url: 'javascript:alert(1)' }]) })).status).toBe(422)
    expect((await call(api, { method: 'POST', cookie: admin, body: digitalProduct([{ kind: 'file', key: 'm-00', name: 'x', size: 1 }]) })).status).toBe(422)

    const files = [{ kind: 'file', ...one }, { kind: 'file', ...two }, { kind: 'link', name: '', url: 'https://drive.example.com/kelas' }]
    const saved = await (await call(api, { method: 'POST', cookie: admin, body: digitalProduct(files, 'Kata sandi: resep2026') })).json<Product>()
    expect(saved).toMatchObject({ digital: true, digitalNote: 'Kata sandi: resep2026', trackStock: false, digitalFiles: [
      { kind: 'file', key: one.key, name: 'ebook.pdf', size: 4 }, { kind: 'file', key: two.key, name: 'bonus.zip' },
      { kind: 'link', name: 'https://drive.example.com/kelas', url: 'https://drive.example.com/kelas' },
    ] })

    // Dropping a file deletes it from R2; a physical product keeps no digital fields.
    const { id: _i, code: _c, createdAt: _a, updatedAt: _u, archivedAt: _r, ...input } = saved
    await call(`${api}/${saved.code}`, { method: 'PUT', cookie: admin, body: { ...input, digitalFiles: saved.digitalFiles!.filter((f) => f.kind !== 'file' || f.key !== two.key) } })
    expect(await env.FILES.get(two.key)).toBeNull()
    expect(await env.FILES.get(one.key)).not.toBeNull()
    const physical = await (await call(api, { method: 'POST', cookie: admin, body: productInput(3, { digitalNote: 'abaikan' }) })).json<Product>()
    expect(physical).toMatchObject({ digital: false, digitalFiles: [], digitalNote: '' })

    // Deleting the product (no orders) deletes its files.
    expect((await call(`${api}/${saved.code}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await env.FILES.get(one.key)).toBeNull()
  })
})
