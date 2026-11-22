import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import ssrPlugin from 'vite-ssr-components/plugin'
import tailwindcss from '@tailwindcss/vite'
import { buildDefine } from './scripts/lib/build-info'

// A throwaway dev config for isolated browser checks (AGENTS.project.md): the same app, but its Durable Object
// state lives in a temp directory instead of the shared .wrangler/state the user tests in. Deleted after use.
export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  define: buildDefine(),
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('"use client"')) return
        warn(warning)
      },
    },
  },
  plugins: [
    cloudflare({ persistState: { path: '/tmp/donations-ephemeral-state' } }),
    ssrPlugin(),
    tailwindcss(),
  ],
})
