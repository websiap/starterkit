// The project's bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Transfer proofs, photos of cash entries, and the signature. Never served directly: only through routes that check access. */
    PRIVATE_FILES: R2Bucket
  }
}
