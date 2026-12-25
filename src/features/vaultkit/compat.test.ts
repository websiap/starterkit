import { describe, expect, it } from 'vitest'
import { enc, owner, type Cipher } from './testing'

// Requests in the shapes the official clients build (bitwarden/clients CipherRequest, bitwarden/android CipherJsonRequest, older
// PascalCase bodies), and cases other servers got wrong (the list follows NodeWarden's vault-compatibility tests; the code is ours).

const passkey = { credentialId: enc(1), keyType: enc(2), keyAlgorithm: enc(3), keyCurve: enc(4), keyValue: enc(5), rpId: enc(6), rpName: null, userHandle: null, userName: '', userDisplayName: null, counter: enc(7), discoverable: enc(8), creationDate: '2026-01-01T00:00:00.000Z' }
const sealed = JSON.stringify({ format_version: 1, wrapped_cek: enc('cek'), envelope: 'QUJDREVG' })
const login = { username: enc(10), password: enc(11), totp: null, uris: [{ uri: enc(12), uriChecksum: enc(13), match: null }], autofillOnPageLoad: null, passwordRevisionDate: null, fido2Credentials: [passkey] }
const SHAPES: Record<string, { body: Record<string, unknown>; kept: Record<string, unknown> }> = {
  'browser, desktop, and CLI': {
    body: { type: 1, encryptedFor: 'x', folderId: null, organizationId: null, name: enc(20), notes: null, favorite: false, reprompt: 0, key: enc(21), login, fields: [{ type: 3, name: enc(22), value: null, linkedId: 100 }], passwordHistory: [{ password: enc(23), lastUsedDate: '2026-01-01T00:00:00.000Z' }], archivedDate: null },
    kept: { type: 1, name: enc(20), key: enc(21), login, fields: [{ type: 3, name: enc(22), value: null, linkedId: 100 }] },
  },
  'Android, no name but encrypted data': { body: { type: 2, name: null, notes: null, data: enc(30), secureNote: { type: 0 }, favorite: true }, kept: { type: 2, name: null, data: enc(30), favorite: true } },
  'the SDK\'s sealed item': { body: { type: 1, name: null, data: sealed, favorite: false, reprompt: 0 }, kept: { type: 1, data: sealed } },
  'an older app: wrapped, PascalCase, type as text': { body: { Cipher: { Type: '1', Name: enc(40), Login: { Username: enc(41), Uris: [{ Uri: enc(42), Match: 3 }] }, Favorite: true } }, kept: { type: 1, name: enc(40), favorite: true, login: { username: enc(41), uris: [{ uri: enc(42), match: 3 }] } } },
}

describe('requests of the official clients', () => {
  it.each(Object.entries(SHAPES))('%s: created, synced, edited, and imported unchanged', async (_, { body, kept }) => {
    const vault = await owner()
    const created = await vault.api('/ciphers', 'POST', body)
    expect(created.status).toBe(200)
    const item = await created.json<Cipher>()
    expect(item).toMatchObject(kept)
    const sync = await (await vault.api('/sync')).json<{ ciphers: Cipher[] }>()
    expect(sync.ciphers).toMatchObject([kept])
    expect((await vault.api(`/ciphers/${item.id}`, 'PUT', { ...body, lastKnownRevisionDate: item.revisionDate })).status).toBe(200)
    if ('Cipher' in body) return // an import never wraps its items
    expect((await vault.api('/ciphers/import', 'POST', { ciphers: [body], folders: [{ name: enc(50) }], folderRelationships: [{ key: 0, value: 0 }] })).status).toBe(200)
    const { ciphers, folders } = await vault.contents()
    expect(ciphers.find(cipher => cipher.id !== item.id)).toMatchObject({ ...kept, folderId: folders[0]!.id })
  })
})

describe('cases other servers got wrong', () => {
  it('of two saves from the same revision only one counts on the web', async () => {
    const vault = await owner()
    const item = await (await vault.api('/ciphers', 'POST', { type: 1, name: enc(1) })).json<Cipher>()
    const { stamp } = await vault.contents()
    const answers = await Promise.all([2, 3].map(n => vault.web(`/ciphers/${item.id}`, 'PUT', { ...item, name: enc(n), lastKnownRevisionDate: item.revisionDate }, stamp)))
    expect(answers.map(answer => answer.status).sort()).toEqual([200, 409])
  })

  it('a deleted item never comes back', async () => {
    const vault = await owner()
    const item = await (await vault.api('/ciphers', 'POST', { type: 1, name: enc(1) })).json<Cipher>()
    expect((await vault.api(`/ciphers/${item.id}`, 'DELETE')).status).toBe(200)
    for (const [path, method] of [['', 'PUT'], ['', 'POST'], ['/partial', 'PUT'], ['/restore', 'PUT'], ['/delete', 'PUT']] as const) {
      expect((await vault.api(`/ciphers/${item.id}${path}`, method, { ...item, lastKnownRevisionDate: item.revisionDate })).status, `${method} ${path}`).toBe(404)
    }
    expect(await (await vault.api('/ciphers/restore', 'PUT', { ids: [item.id] })).json()).toMatchObject({ data: [] })
    expect((await vault.contents()).ciphers).toEqual([])
  })
})
