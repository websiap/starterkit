import { definePlugin, read, steps, type RpcContext, type RpcOf } from '@/server/plugin'
import { registerProductSync } from '@/features/cf/sync'
import type { RecordInput } from './contract'
import { listRecords, writeRecord } from './live'
import * as dns from './server'
import { dnsSync } from './sync'

// DNS records of every account (docs/cf-manager/SPEC.md "DNS"): a snapshot for search, live reads and writes per zone.
registerProductSync(dnsSync)

const plugin = definePlugin({
  name: 'cfdns',
  after: ['cf'],
  migrations: [{ name: 'cfdns_0001_records', sql: dns.MIGRATION }],
  rpc: {
    cfdnsZones: read(({ sql }: RpcContext) => dns.zones(sql)),
    cfdnsSearch: read(({ sql }: RpcContext, q: string) => dns.search(sql, q)),
    cfdnsList: read((ctx: RpcContext, account: string, zone: string) => listRecords(ctx, account, zone)),
    cfdnsWrite: steps((ctx: RpcContext, account: string, zone: string, record: string | null, input: RecordInput | null) => writeRecord(ctx, account, zone, record, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
