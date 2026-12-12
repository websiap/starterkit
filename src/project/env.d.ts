// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Store images: products, banners (served at /media/:key). */
    FILES: R2Bucket
  }
}
