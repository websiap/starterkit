import { definePlugin } from '@/server/plugin'

// The starter's landing pages: the public home (/), the app home (/app), and the admin dashboard (/admin).
// A project with its own disables this plugin (`disabled: ['home']` in src/project/config.ts) and serves those paths
// from one of its plugins.
export default definePlugin({ name: 'home' })
