// The project's bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Uploaded files and preview images, under `<user id>/<asset id>`. */
    FILES: R2Bucket
  }
}
