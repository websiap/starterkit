import { env } from 'cloudflare:workers'
import { QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import { backupNotes } from '@/features/backup/admin/notes'
import { dumpChunks } from '@/features/backup/dump'
import { clients } from '@/ui/clients'
import { queryClient } from '@/ui/shared'
import { call } from '../../../tests/helpers'
import { EmailPane } from './app/MailView'
import type { EmailDetail } from './contract'
import { aliasOf, emptyBucket, receive, sql, world } from './fixtures'

// What a backup leaves out, and what an email shows when its files are gone (docs/mailbox/SPEC.md "R2"): a restore
// brings back the rows, never the files in the bucket.

afterEach(async () => { queryClient.clear(); await emptyBucket() })

const mail = {
  text: 'Teks polos invoice', html: '<p>Tampilan berwarna <img src="https://jauh.example/a.png"></p>',
  attachments: [{ name: 'invoice.pdf', type: 'application/pdf', body: 'ISI-PDF' }, { name: 'foto.png', type: 'image/png', body: 'ISI-PNG' }],
}
const open = async (id: string, cookie: string) => (await call(`/api/mailbox/emails/${id}`, { cookie })).json<EmailDetail>()
const pane = (email: EmailDetail) => {
  queryClient.setQueryData([`/api/mailbox/emails/${email.id}`], email)
  return renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(QueryClientProvider, { client: queryClient }, createElement(EmailPane, { id: email.id, onClose: () => {} }))))
}

it('leaves files and formatted text out of the backup, and the Backup page says so', async () => {
  await world()
  await aliasOf('kerja')
  await receive('kerja', mail)
  const file = await sql(db => [...dumpChunks(db, { appName: 'Mailbox', username: 'owner', now: new Date() })].join(''))
  expect(file).toContain('Teks polos invoice')
  expect(file).toContain('invoice.pdf') // the name, not the content
  for (const absent of ['ISI-PDF', btoa('ISI-PDF'), '<p>', 'jauh.example']) expect(file).not.toContain(absent)

  const note = backupNotes(clients, true).map(Note => renderToStaticMarkup(createElement(Note))).join('')
  for (const words of ['Lampiran', '.eml', '200.000 huruf', 'tekan nama lampirannya']) expect(note).toContain(words)
  expect(note).not.toContain('Foto dan file tidak ikut') // the starter's general note
})

it('opens an email with all its files as before', async () => {
  const { sari } = await world()
  await aliasOf('kerja')
  const email = await open(await receive('kerja', mail), sari)
  expect(email.lost_files).toEqual([])
  expect(email).not.toHaveProperty('keys')
  const shown = pane(email)
  for (const part of ['<iframe', '/raw"', `/api/mailbox/attachments/${email.attachments[0]!.id}`, 'Tampilkan gambar']) expect(shown).toContain(part)
  expect(shown).not.toContain('penyimpanan')
})

it('shows the text of an email whose files are gone, says what is missing, and offers no dead links', async () => {
  const { sari } = await world()
  await aliasOf('kerja')
  const id = await receive('kerja', mail)
  await emptyBucket()
  const email = await open(id, sari)
  expect(new Set(email.lost_files)).toEqual(new Set(['raw', 'html', ...email.attachments.map(file => file.id)]))
  const shown = pane(email)
  expect(shown).toContain('Sudah tidak ada di penyimpanan: tampilan aslinya, lampiran, file .eml.')
  expect(shown).toContain('Teks polos invoice')
  expect(shown).toContain('invoice.pdf')
  for (const dead of ['<iframe', '/raw"', '/api/mailbox/attachments/', 'Tampilkan gambar']) expect(shown).not.toContain(dead)

  for (const path of [`emails/${id}/body`, `emails/${id}/raw`, `attachments/${email.attachments[0]!.id}`]) {
    const response = await call(`/api/mailbox/${path}`, { cookie: sari })
    expect([path, response.status, await response.json()]).toEqual([path, 404, { error: 'File ini sudah tidak ada di penyimpanan.' }])
  }
})

it('marks only the missing attachment, also under the keys of mail from before the shared inbox', async () => {
  const { sari } = await world()
  await aliasOf('kerja')
  const id = await receive('kerja', mail)
  // Move the files to the old `<user_id>/<email_id>/...` keys.
  for (const { key } of (await env.MAIL.list()).objects) {
    await env.MAIL.put(key.replace('mail/', '2/'), await (await env.MAIL.get(key))!.arrayBuffer())
    await env.MAIL.delete(key)
  }
  await sql(db => {
    db.exec("UPDATE mailbox_emails SET raw_key = replace(raw_key, 'mail/', '2/'), html_key = replace(html_key, 'mail/', '2/')")
    db.exec("UPDATE mailbox_attachments SET r2_key = replace(r2_key, 'mail/', '2/')")
  })
  const [pdf, png] = (await open(id, sari)).attachments
  expect((await open(id, sari)).lost_files).toEqual([])
  await env.MAIL.delete(`2/${id}/att/${pdf!.id}`)
  const email = await open(id, sari)
  expect(email.lost_files).toEqual([pdf!.id])
  const shown = pane(email)
  expect(shown).toContain('Sudah tidak ada di penyimpanan: lampiran.')
  expect(shown).toContain('<iframe')
  expect(shown).not.toContain(`/api/mailbox/attachments/${pdf!.id}`)
  expect(shown).toContain(`/api/mailbox/attachments/${png!.id}`)
})

it('names the front page a shared inbox', async () => {
  await world()
  const page = await (await call('/')).text()
  expect(page).toContain('Kotak email bersama')
  expect(page).not.toMatch(/pribadi/i)
})
