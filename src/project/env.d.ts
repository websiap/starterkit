// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Uploaded files (attachments, documents, voice notes, avatars, the logo). Private: served through authenticated routes. */
    FILES: R2Bucket
  }
}
