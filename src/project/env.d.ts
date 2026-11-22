// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Raw .eml files, HTML bodies, and attachments of received mail. */
    MAIL: R2Bucket
  }
}
