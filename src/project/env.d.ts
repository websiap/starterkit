// The project's bindings and secrets, added to the starter's Cloudflare.Env. Keep in sync with wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    /** Image bytes of the blog's media library. Metadata and uses stay in the Durable Object's SQLite. */
    MEDIA: R2Bucket
  }
}
