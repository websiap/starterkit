import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import ssrPlugin from 'vite-ssr-components/plugin'
import Pages from 'vite-plugin-pages'
import tailwindcss from '@tailwindcss/vite'

// bcryptjs (only used to check password hashes imported from the old app) imports Node's `crypto` as a fallback for random bytes.
// Workers have Web Crypto and no `nodejs_compat` flag here, and a bare `import "crypto"` would stop the Worker from loading at all.
// Checking a hash never needs random bytes, so that import is replaced by an empty module.
const withoutNodeCrypto = {
  name: 'bcryptjs-without-node-crypto',
  enforce: 'pre' as const,
  resolveId(source: string, importer?: string) { return source === 'crypto' && importer?.includes('/node_modules/bcryptjs/') ? '\0bcryptjs-no-crypto' : null },
  load(id: string) { return id === '\0bcryptjs-no-crypto' ? 'export default undefined' : null },
}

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
    withoutNodeCrypto,
    cloudflare(),
    ssrPlugin(),
    tailwindcss(),
    // One route module per SPA so each bundle contains only its own pages.
    Pages({ moduleId: '~app-pages', dirs: [{ dir: 'src/routes/app', baseRoute: 'app' }], resolver: 'react', importMode: 'sync' }),
    Pages({ moduleId: '~admin-pages', dirs: [{ dir: 'src/routes/admin', baseRoute: 'admin' }], resolver: 'react', importMode: 'sync' }),
  ]
})
