// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Private R2 bucket for AlurKerja attachments (`file` widgets and `file_upload` form fields). */
    FILES: R2Bucket
  }
}
