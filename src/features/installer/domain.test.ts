import { describe, expect, it } from 'vitest'
import type { Cf, CfCall, CfResult } from './deploy/cloudflare'
import { attachDomain, hostnameIn, listDomains, listZones } from './deploy/domain'
import { apiTokenLink } from './deploy/oauth'

const ACCOUNT = '0123456789abcdef0123456789abcdef'

/** An account with zones and Worker domains behind the Cf interface; records what it was asked. */
function account(zones: { id: string; name: string }[], attached: { id: string; hostname: string; service: string; zone_name?: string }[] = []) {
  const calls: CfCall[] = []
  const reply = (result: unknown, status = 200, message = 'gagal'): CfResult => ({ status, success: status < 400, result, errors: status < 400 ? [] : [{ code: status, message }] })
  const cf: Cf = async call => {
    calls.push(call)
    const [path, query = ''] = call.path.split('?')
    const params = new URLSearchParams(query)
    if (call.method === 'GET' && path === '/zones') {
      if (params.get('account.id') !== ACCOUNT) return reply(null, 403)
      const page = Number(params.get('page'))
      return reply(zones.slice((page - 1) * 50, page * 50))
    }
    if (path === `/accounts/${ACCOUNT}/workers/domains`) {
      if (call.method === 'GET') return reply(attached.filter(entry => !params.get('service') || entry.service === params.get('service')))
      const body = call.json as { hostname: string; service: string; zone_id: string }
      if (!zones.some(zone => zone.id === body.zone_id)) return reply(null, 400, 'zone tidak dikenal')
      attached = [...attached.filter(entry => entry.hostname !== body.hostname), { id: `d-${body.hostname}`, hostname: body.hostname, service: body.service }]
      return reply({ hostname: body.hostname })
    }
    throw new Error(`unexpected call ${call.method} ${call.path}`)
  }
  return { cf, calls, attached: () => attached }
}

const SITE = { id: 'z1', name: 'toko.id' }

describe('custom domain', () => {
  it('builds the hostname from a zone and one subdomain label, or the zone itself', () => {
    expect(hostnameIn(SITE, 'Kasir')).toBe('kasir.toko.id')
    expect(hostnameIn(SITE, ' kasir. ')).toBe('kasir.toko.id')
    expect(hostnameIn(SITE, '')).toBe('toko.id')
  })

  it('refuses a prefix that is not one valid label', () => {
    for (const prefix of ['a.b', 'a/b', 'a:80', '*', 'a b', '-a', 'a-', 'a_b', 'a'.repeat(64)]) expect(() => hostnameIn(SITE, prefix), prefix).toThrow()
  })

  it('lists the account\'s active zones by name, across pages', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ id: `z${i}`, name: `d${String(i).padStart(3, '0')}.id` }))
    const { cf, calls } = account(many.slice().reverse())
    const zones = await listZones(cf, ACCOUNT)
    expect(zones).toHaveLength(120)
    expect(zones[0]!.name).toBe('d000.id')
    expect(calls).toHaveLength(3) // 50 + 50 + 20
    expect(calls[0]!.path).toBe(`/zones?account.id=${ACCOUNT}&status=active&per_page=50&page=1`)
  })

  it('says what the token lacks when zones cannot be read', async () => {
    const { cf } = account([])
    await expect(listZones(async call => ({ ...(await cf(call)), status: 403, success: false, errors: [] }), ACCOUNT)).rejects.toThrow(/Membaca daftar domain gagal: token tidak punya izin/)
  })

  it('attaches a hostname to the Worker in its zone, and repeating it keeps one entry', async () => {
    const { cf, calls, attached } = account([SITE])
    expect(await attachDomain(cf, ACCOUNT, 'resto', SITE, 'kasir')).toBe('kasir.toko.id')
    expect(calls[0]).toMatchObject({ method: 'PUT', path: `/accounts/${ACCOUNT}/workers/domains`, json: { hostname: 'kasir.toko.id', service: 'resto', zone_id: 'z1', environment: 'production' } })
    await attachDomain(cf, ACCOUNT, 'resto', SITE, 'kasir')
    expect(attached()).toHaveLength(1)
  })

  it('sends nothing for an invalid subdomain, and reports a refusal from Cloudflare', async () => {
    const { cf, calls } = account([SITE])
    await expect(attachDomain(cf, ACCOUNT, 'resto', SITE, 'a.b')).rejects.toThrow(/satu bagian subdomain/)
    expect(calls).toHaveLength(0)
    await expect(attachDomain(cf, ACCOUNT, 'resto', { id: 'gone', name: 'toko.id' }, '')).rejects.toThrow(/Memasang toko.id gagal: zone tidak dikenal/)
  })

  it('lists only this Worker\'s domains', async () => {
    const { cf } = account([SITE], [
      { id: 'a', hostname: 'kasir.toko.id', service: 'resto', zone_name: 'toko.id' },
      { id: 'b', hostname: 'lain.toko.id', service: 'other', zone_name: 'toko.id' },
    ])
    expect(await listDomains(cf, ACCOUNT, 'resto')).toEqual([{ id: 'a', hostname: 'kasir.toko.id', zoneName: 'toko.id' }])
  })

  it('asks for zone permissions only in the domain token link', () => {
    const keys = (domain: boolean) => (JSON.parse(new URL(apiTokenLink({ domain })).searchParams.get('permissionGroupKeys')!) as { key: string }[]).map(entry => entry.key)
    expect(keys(false)).not.toContain('zone')
    expect(keys(false)).not.toContain('dns')
    expect(keys(true)).toEqual(expect.arrayContaining(['workers_scripts', 'zone', 'dns', 'workers_routes']))
    expect(keys(true)).not.toContain('workers_r2')
  })
})
