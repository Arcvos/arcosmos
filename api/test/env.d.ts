// Bindings the tests read that `wrangler types` doesn't list: secrets come from .dev.vars.
declare namespace Cloudflare {
  interface Env {
    DATABASE_URL?: string
    ARCOSMOS_TEST_DATABASE?: 'fixture'
    INTERNAL_TOKEN?: string
    GOOGLE_CLIENT_ID?: string
    GOOGLE_CLIENT_SECRET?: string
    GITHUB_CLIENT_ID?: string
    GITHUB_CLIENT_SECRET?: string
  }
}
