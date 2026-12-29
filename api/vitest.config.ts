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
// ARCOSMOS_TEST_DATABASE=fixture (`pnpm --filter api test:fixture`, and CI) runs them on the
// fixture database instead, which FIXTURE_DATABASE_URL names (AGENTS.md, The fixture
// database). Then a missing database, a skip that doesn't say it needs the full data, and a
// test that checks nothing all fail.
//
// Every route needs a key: test/setup.ts gives each test file its own (test/fixture-keys.ts).
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import SkipsReporter from './test/skips-reporter.ts'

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

const ON_FIXTURE = process.env.ARCOSMOS_TEST_DATABASE === 'fixture'
if (process.env.ARCOSMOS_TEST_DATABASE && !ON_FIXTURE) {
  throw new Error(`ARCOSMOS_TEST_DATABASE is "fixture" or unset, not "${process.env.ARCOSMOS_TEST_DATABASE}".`)
}

/** Which database the suite reads: the fixture's, none, or .dev.vars's. */
function databaseBindings(): Record<string, string> {
  if (!ON_FIXTURE) return process.env.ARCOSMOS_TEST_NO_DB ? { DATABASE_URL: '' } : {}
  const url = process.env.FIXTURE_DATABASE_URL
  if (!url) throw new Error('FIXTURE_DATABASE_URL is not set: the suite was asked to run on the fixture database.')
  if (process.env.ARCOSMOS_TEST_NO_DB) throw new Error('ARCOSMOS_TEST_NO_DB and ARCOSMOS_TEST_DATABASE=fixture contradict each other.')
  // Every way the Worker and the tests reach a database, so none is left on another one.
  process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = url
  process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_FRESH = url
  return { DATABASE_URL: url, ARCOSMOS_TEST_DATABASE: 'fixture' }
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
        bindings: { ...AUTH, ...BILLING, ...databaseBindings() },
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
          RL_BAD_KEYS: { namespace_id: '1011', ...UNLIMITED },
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
    ...(ON_FIXTURE && {
      globalSetup: ['test/global-setup.ts'],
      reporters: ['default', ...(process.env.GITHUB_ACTIONS ? ['github-actions'] : []), new SkipsReporter()],
      // A test that finds its data missing and returns early checks nothing.
      expect: { requireAssertions: true },
    }),
  },
})
