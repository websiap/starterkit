import { describe, expect, it } from 'vitest'
import { decryptSecret, encryptSecret } from '@/features/settings/crypto'

const KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'

describe('secret encryption', () => {
  it('round-trips and stores v1:<iv>:<ciphertext> without the plaintext', async () => {
    const stored = await encryptSecret(KEY, 'ai.key', 'sk-PLAINTEXT-123')
    expect(stored).toMatch(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/)
    expect(stored).not.toContain('PLAINTEXT')
    expect(await decryptSecret(KEY, 'ai.key', stored)).toBe('sk-PLAINTEXT-123')
  })

  it('handles non-ASCII text', async () => {
    expect(await decryptSecret(KEY, 'ai.key', await encryptSecret(KEY, 'ai.key', 'rahasia-é-日本'))).toBe('rahasia-é-日本')
  })

  it('uses a fresh IV every time', async () => {
    const [a, b] = [await encryptSecret(KEY, 'ai.key', 'same'), await encryptSecret(KEY, 'ai.key', 'same')]
    expect(a).not.toBe(b)
  })

  it('fails with another key, another setting key, or tampered data', async () => {
    const stored = await encryptSecret(KEY, 'ai.key', 'secret')
    await expect(decryptSecret('ff'.repeat(32), 'ai.key', stored)).rejects.toThrow()
    await expect(decryptSecret(KEY, 'ai.other', stored)).rejects.toThrow()
    const [version, iv, data] = stored.split(':')
    const flipped = data!.startsWith('A') ? 'B' + data!.slice(1) : 'A' + data!.slice(1)
    await expect(decryptSecret(KEY, 'ai.key', `${version}:${iv}:${flipped}`)).rejects.toThrow()
  })

  it('rejects an unknown version and malformed stored text', async () => {
    await expect(decryptSecret(KEY, 'ai.key', 'v2:aaaa:bbbb')).rejects.toThrow()
    await expect(decryptSecret(KEY, 'ai.key', 'garbage')).rejects.toThrow()
  })

  it('fails closed on a missing or malformed SETTINGS_KEY', async () => {
    for (const bad of [undefined, '', 'short', 'z'.repeat(64), KEY.slice(1), KEY + '00']) {
      await expect(encryptSecret(bad as string, 'ai.key', 'x'), String(bad)).rejects.toThrow(/SETTINGS_KEY/)
      await expect(decryptSecret(bad as string, 'ai.key', 'v1:aaaa:bbbb'), String(bad)).rejects.toThrow(/SETTINGS_KEY/)
    }
  })
})
