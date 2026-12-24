// The project's bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Images and audio of questions. Never served directly: only through the route that checks access. */
    FILES: R2Bucket
  }
}
