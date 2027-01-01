import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import ssrPlugin from 'vite-ssr-components/plugin'
import { readFileSync } from 'node:fs'
import { parseTemplate, testBindings } from './scripts/lib/dev-vars-template'
import { buildDefine } from './scripts/lib/build-info'
import { projectConfig } from './scripts/lib/project-config'

// A disabled plugin's tests are skipped along with the plugin (src/project/config.ts, only in a project).
const project = await projectConfig()

export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  // Not the project's locale: the starter's tests assert on Indonesian text, and they run in every project.
  define: buildDefine(),
  plugins: [
    ssrPlugin(),
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      // Tests never reach Cloudflare (no login in CI); a test fakes a binding that only exists there (Workers AI).
      remoteBindings: false,
      // Every secret in .dev.vars.example, the project's own included, with a fixed test value.
      miniflare: { bindings: testBindings(parseTemplate(readFileSync('./.dev.vars.example', 'utf8'))) },
    }),
  ],
  test: {
    // Shared tests (backup, lock, core) in tests/; each plugin's next to its code.
    include: ['tests/**/*.test.ts', 'src/features/*/**/*.test.ts'],
    exclude: (project.disabled ?? []).map(name => `src/features/${name}/**`),
    setupFiles: ['./tests/setup.ts'],
    // GitHub's runners stall for seconds: a test of a pure function in tests/plugins.test.ts took 5.8 s there (run
    // 52710105173), and the afterEach of tests/setup.ts, a few milliseconds of work, more than 10 s (run 52715644336).
    // Elsewhere Vitest's defaults, so a slow test shows. A test's or hook's own timeout goes before these.
    testTimeout: process.env.GITHUB_ACTIONS ? 20_000 : 5_000,
    hookTimeout: process.env.GITHUB_ACTIONS ? 30_000 : 10_000, // testTimeout does not cover hooks
    // Vitest turns CSS it does not include into an empty module, ?raw imports too. Include only ?raw requests under
    // src/ so tests can read any stylesheet's source (tests/css.test.ts) without processing side-effect CSS imports.
    css: { include: [/\/src\/.*\.css\?(?:.*&)?raw(?:[=&]|$)/] },
    // When a stream returned over RPC errors (the backup time limit in tests/backup-server.test.ts), workerd also
    // rejects a promise of its own on the receiving side. The test catches the error from read(); this second
    // rejection is unreachable from test code (an `unhandledrejection` listener sees it but cannot stop the report).
    onUnhandledError: (error) => (error as { message?: string })?.message !== 'ReadableStream received over RPC disconnected prematurely.',
  },
})
