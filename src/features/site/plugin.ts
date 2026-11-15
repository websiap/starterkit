import { definePlugin } from '@/server/plugin'

// The site title setting and the public layout. A project cannot disable it.
export default definePlugin({ name: 'site', required: true })
