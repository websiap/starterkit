import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import ssrPlugin from 'vite-ssr-components/plugin'

export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  plugins: [
    ssrPlugin(),
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: { bindings: { AUTH_PEPPER: 'test-pepper-0123456789abcdef0123456789', SETTINGS_KEY: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', QR_SECRET: 'test-qr-secret-0123456789abcdef0123456789' } },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['./tests/setup.ts'] },
})
