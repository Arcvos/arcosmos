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
 * are named as in production, a secret test/sessions.ts signs its sessions with, and the
 * MCP endpoint at the suite's API origin, which access tokens are issued for.
 */
const AUTH = {
  AUTH_URL: 'https://arcosmos.test',
  BETTER_AUTH_SECRET: 'test-suite-secret-not-for-production',
  MCP_URL: 'https://api.test/mcp',
}

/**
 * Billing as the suite sees it: configured, with a sandbox key the real Stripe never sees
 * (the billing tests stand a fake in for it, test/billing.ts) and the webhook's secret,
 * which test/billing.ts signs its events with.
 */
const BILLING = {
  STRIPE_SECRET_KEY: 'rk_test_suite_never_sent_to_stripe',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_suite_secret',
}

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      // The suite stays offline: the bucket, which `wrangler dev` reads from Cloudflare
      // (wrangler.jsonc), is a local, empty one here. Tests of the Gaia tiles bind a fixture
      // build instead (test/gaia-fixture.ts).
      remoteBindings: false,
      miniflare: {
        bindings: { ...AUTH, ...BILLING, ...(process.env.ARCOSMOS_TEST_NO_DB ? { DATABASE_URL: '' } : {}) },
        // An integration test makes far more requests a second than any plan allows an account.
        ratelimits: {
          RL_FREE: { namespace_id: '1003', ...UNLIMITED },
          RL_STARTER: { namespace_id: '1004', ...UNLIMITED },
          RL_PRO: { namespace_id: '1005', ...UNLIMITED },
          RL_TEAM: { namespace_id: '1006', ...UNLIMITED },
          RL_VISITOR: { namespace_id: '1002', ...UNLIMITED },
          RL_SIGN_IN: { namespace_id: '1007', ...UNLIMITED },
          RL_GAIA: { namespace_id: '1008', ...UNLIMITED },
          RL_UNCACHED: { namespace_id: '1010', ...UNLIMITED },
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
