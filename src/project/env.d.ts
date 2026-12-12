// This project's bindings (Cloudflare.Env), next to the starter's in src/cloudflare-env.d.ts.
declare namespace Cloudflare {
  interface Env {
    /** The static assets (`assets.binding` in wrangler.jsonc): the region files under public/api/v1. */
    ASSETS: Fetcher
    /** Per-IP limit of the Worker endpoints under /api/v1 (`ratelimits` in wrangler.jsonc). */
    WILAYAH_LIMIT: RateLimit
  }
}
