import { definePlugin } from '@/server/plugin'
import { migrations } from './schema'

export default definePlugin({
  name: 'jadwal',
  after: ['auth', 'settings'],
  migrations,
})
