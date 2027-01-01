import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import ssrPlugin from 'vite-ssr-components/plugin'
import tailwindcss from '@tailwindcss/vite'
import { assetHeadersPlugin } from './scripts/lib/asset-headers'
import { buildDefine } from './scripts/lib/build-info'
import { projectConfig } from './scripts/lib/project-config'

// Bindings that only exist on Cloudflare (Workers AI, Vectorize) would make `dev` and `preview` open a remote session,
// which needs a Cloudflare login (the release smoke test in CI has none) and spends the account's usage. Off unless
// CLOUDFLARE_REMOTE_BINDINGS=1; the Worker then sees such a binding fail when it is used.
const remoteBindings = process.env.CLOUDFLARE_REMOTE_BINDINGS === '1'

export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  define: buildDefine((await projectConfig()).locale),
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('"use client"')) return
        warn(warning)
      },
    },
  },
  plugins: [
    cloudflare({ remoteBindings }),
    ssrPlugin(),
    tailwindcss(),
    assetHeadersPlugin(),
  ]
})
