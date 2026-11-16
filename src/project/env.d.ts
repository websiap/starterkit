// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Selfies, attendance report photos, and leave attachments. */
    FILES: R2Bucket
  }
}
