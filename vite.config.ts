import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import ssrPlugin from 'vite-ssr-components/plugin'
import Pages from 'vite-plugin-pages'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  plugins: [cloudflare(), ssrPlugin(), tailwindcss(), Pages({
    dirs: [{ dir: 'src/routes/admin', baseRoute: 'admin' }],
    resolver: 'react',
    importMode: 'sync',
  })]
})
