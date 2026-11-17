// This project's bindings, added to the Worker's environment type (wrangler.jsonc).
declare namespace Cloudflare {
  interface Env {
    /** Client ID of the Cloudflare OAuth client. Empty: only the manual API token is offered. */
    CF_OAUTH_CLIENT_ID: string
    /** Release zips, written by .github/workflows/release.yml. */
    RELEASES: R2Bucket
    /** Requests per signed-in user to the relay and the probe. */
    RELAY_LIMIT: RateLimit
  }
}
