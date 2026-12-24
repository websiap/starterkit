// The project's bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Images and audio of questions. Never served directly: only through the routes that check access. Absent when the account has no R2: the app then works without files. */
    FILES?: R2Bucket
  }
}
