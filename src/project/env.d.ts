// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Creator images and product files (served through the kios plugin). */
    FILES: R2Bucket
  }
}
