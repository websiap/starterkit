// The project's bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Uploaded files and preview images, under `<user id>/<asset id>`. */
    FILES: R2Bucket
    /** Cloudflare Browser Run, for pages a plain request cannot read (src/features/keepit/render.ts). */
    BROWSER: BrowserRun
    /** Workers AI, for tags and summaries (src/features/keepit/model.ts). */
    AI: Ai
  }
}
