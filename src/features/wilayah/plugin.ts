// The wilayah plugin: Worker endpoints of the public region API (docs/wilayah/SPEC.md). Region data is static JSON
// under public/api/v1, served as assets; nothing here touches the Durable Object.
import { definePlugin } from '@/server/plugin'

const plugin = definePlugin({
  name: 'wilayah',
  serverApi: { prefix: '/api/v1', cors: true, error: c => c.json({ error: 'Terjadi kesalahan di server.' }, 500, { 'Cache-Control': 'no-store' }) },
})
export default plugin
