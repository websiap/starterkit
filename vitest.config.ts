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
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    // When a stream returned over RPC errors (the backup time limit in tests/backup-server.test.ts), workerd also
    // rejects a promise of its own on the receiving side. The test catches the error from read(); this second
    // rejection is unreachable from test code (an `unhandledrejection` listener sees it but cannot stop the report).
    onUnhandledError: (error) => (error as { message?: string })?.message !== 'ReadableStream received over RPC disconnected prematurely.',
  },
})
