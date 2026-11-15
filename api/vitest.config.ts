// Tests run inside workerd, the Workers runtime, through @cloudflare/vitest-plugin: the
// same runtime, bindings and compatibility flags as `wrangler dev`, so behavior only
// workerd has (its sockets, its JSON parsing) is what the tests see. The plugin's workerd
// must support wrangler.jsonc's compatibility date; pin a plugin version that does.
//
// The integration tests read the PostgreSQL database `pnpm ingest` loads, through
// DATABASE_URL in .dev.vars (the plugin loads it, as `wrangler dev` does). Without it they
// skip, and the unit and contract tests still run. ARCOSMOS_TEST_NO_DB=1 runs the suite as
// it would without a database, to check exactly that.
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: { bindings: process.env.ARCOSMOS_TEST_NO_DB ? { DATABASE_URL: '' } : {} },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    // Integration tests page through large results and scan for brute-force answers.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
})
