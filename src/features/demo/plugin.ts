import { definePlugin } from '@/server/plugin'

// Demo data for previews and the web demo. The seed runs outside the Worker, through the app's own API
// (`seed.ts`, called by `scripts/seed.ts` and by `seed.test.ts`), so the plugin itself adds nothing to the Worker.
export default definePlugin({ name: 'demo' })
