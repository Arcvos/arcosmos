// Tests run inside workerd, the Workers runtime, through @cloudflare/vitest-plugin: the
// same runtime, bindings and compatibility flags as `wrangler dev`, so behavior only
// workerd has (its sockets, its JSON parsing) is what the tests see. The plugin's workerd
// must support wrangler.jsonc's compatibility date; pin a plugin version that does.
//
// The integration tests read the PostgreSQL database `pnpm ingest` loads, through
// DATABASE_URL in .dev.vars (the plugin loads it, as `wrangler dev` does). Without it they
// skip, and the unit and contract tests still run. ARCOSMOS_TEST_NO_DB=1 runs the suite as
// it would without a database, to check exactly that.
//
// Every route needs a key: test/setup.ts gives each test file its own (test/fixture-keys.ts).
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

/** A rate limit the suite never reaches. The limits themselves are tested with fake limiters. */
const UNLIMITED = { simple: { limit: 1_000_000_000, period: 10 as const } }

/**
 * Sign-in as the suite sees it, whatever .dev.vars says: an https origin, so session cookies
 * are named as in production, and a secret test/sessions.ts signs its sessions with.
 */
const AUTH = { AUTH_URL: 'https://arcosmos.test', BETTER_AUTH_SECRET: 'test-suite-secret-not-for-production' }

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: { ...AUTH, ...(process.env.ARCOSMOS_TEST_NO_DB ? { DATABASE_URL: '' } : {}) },
        // An integration test makes far more requests a second than RL_KEY allows one key.
        ratelimits: {
          RL_KEY: { namespace_id: '1001', ...UNLIMITED },
          RL_VISITOR: { namespace_id: '1002', ...UNLIMITED },
        },
      },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    // Integration tests page through large results and scan for brute-force answers.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
})
