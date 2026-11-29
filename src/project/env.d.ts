// The project's bindings and secrets, added to the starter's Cloudflare.Env. Keep in sync with wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    /** Media bytes of the CMS. Metadata and references stay in the Durable Object's SQLite. */
    MEDIA: R2Bucket
  }
}
