import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import ssrPlugin from 'vite-ssr-components/plugin'
import Pages from 'vite-plugin-pages'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('"use client"')) return
        warn(warning)
      },
    },
  },
  plugins: [
    cloudflare({ persistState: { path: '.wrangler/ulaslink-state' } }),
    ssrPlugin(),
    tailwindcss(),
    // One route module per SPA so each bundle contains only its own pages.
    Pages({ moduleId: '~app-pages', dirs: [{ dir: 'src/routes/app', baseRoute: 'app' }], resolver: 'react', importMode: 'sync' }),
    Pages({ moduleId: '~admin-pages', dirs: [{ dir: 'src/routes/admin', baseRoute: 'admin' }], resolver: 'react', importMode: 'sync' }),
  ]
})
