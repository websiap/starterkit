import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin } from '../../../tests/helpers'
import { ADOPT_SPIKE_VAULT } from './server'

// Vaults made before step 3 belong to no starter account. The upgrade links each to the account with its email, or,
// on a deploy with one vault and one admin without an email (the spike's deploy), gives that admin the vault's email.

const enc = (n: number) => `2.${btoa(`iv-${n}-padding!`)}|${btoa(`ciphertext-${n}`)}|${btoa(`mac-${n}-0123456789abcdef0123`)}`
const inMain = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

/** A vault as the spike made it (lowercased email, no starter account). */
const spikeVault = (email: string) => inMain(sql => sql.exec(`INSERT INTO vaultkit_accounts (id, email, name, password_hash, key,
    private_key, public_key, kdf, kdf_iterations, security_stamp, revision_date, created_at)
  VALUES (?, ?, ?, 'hash', ?, ?, ?, 0, 600000, 'stamp', 'now', 'now')`, crypto.randomUUID(), email.toLowerCase(), email, enc(1), enc(2), btoa('x'.repeat(200))))
/** A second spike vault: the spike's register takes only the first, so copy its row. */
const copyVault = (from: string, to: string) => inMain(sql => {
  const columns = sql.exec<{ name: string }>('PRAGMA table_info(vaultkit_accounts)').toArray().map(column => column.name)
  const values = columns.map(name => name === 'id' ? '?' : name === 'email' ? '?' : name)
  sql.exec(`INSERT INTO vaultkit_accounts (${columns.join(', ')}) SELECT ${values.join(', ')} FROM vaultkit_accounts WHERE email = ?`,
    ...columns.filter(name => name === 'id' || name === 'email').map(name => name === 'id' ? crypto.randomUUID() : to), from)
})
const links = () => inMain(sql => sql.exec<{ email: string; user_id: number | null }>('SELECT email, user_id FROM vaultkit_accounts ORDER BY email').toArray())
const adopt = () => inMain(sql => sql.exec(ADOPT_SPIKE_VAULT))

describe('upgrade of spike vaults', () => {
  it('gives the only admin without an email the only vault, and its email', async () => {
    const { user } = await bootstrapAdmin()
    await inMain(sql => sql.exec('UPDATE users SET email = NULL WHERE id = ?', user.id))
    await spikeVault('Me@Example.test')
    await adopt()
    expect(await links()).toEqual([{ email: 'me@example.test', user_id: user.id }])
    expect(await inMain(sql => sql.exec<{ email: string }>('SELECT email FROM users WHERE id = ?', user.id).one().email)).toBe('me@example.test')
  })

  it('links a vault to the account with its email', async () => {
    const { user } = await bootstrapAdmin()
    const email = await inMain(sql => sql.exec<{ email: string }>('SELECT email FROM users WHERE id = ?', user.id).one().email)
    await spikeVault(email.toUpperCase())
    await adopt()
    expect(await links()).toEqual([{ email: email.toLowerCase(), user_id: user.id }])
  })

  it('links nothing when the match is not clear', async () => {
    const { user } = await bootstrapAdmin()
    await inMain(sql => sql.exec('UPDATE users SET email = NULL WHERE id = ?', user.id))
    await spikeVault('a@example.test')
    await copyVault('a@example.test', 'b@example.test')
    await adopt()
    expect(await links()).toEqual([{ email: 'a@example.test', user_id: null }, { email: 'b@example.test', user_id: null }])
  })
})
