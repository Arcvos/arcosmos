// Bindings the tests read that `wrangler types` doesn't list: secrets come from .dev.vars.
declare namespace Cloudflare {
  interface Env {
    DATABASE_URL?: string
    INTERNAL_TOKEN?: string
  }
}
