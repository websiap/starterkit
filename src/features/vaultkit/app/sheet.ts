// The emergency sheet of /app/vault: a page to print and keep somewhere safe. It holds what a person needs to reach the
// vault again (email, server URL) and a blank line to write the master password by hand. Never the password itself.

const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)

export function emergencySheetHtml(email: string, serverUrl: string, appName: string): string {
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Lembar darurat ${escape(appName)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}dt{font-weight:600;margin-top:1rem}
.line{border-bottom:1px solid #000;height:2.5rem}small{color:#555}</style></head><body>
<h1>Lembar darurat brankas</h1>
<p>Simpan lembar ini di tempat aman. Tanpa master password, isi brankas tidak bisa dibuka oleh siapa pun, termasuk admin.</p>
<dl><dt>Email</dt><dd>${escape(email)}</dd><dt>Server URL (aplikasi Bitwarden: Self-hosted)</dt><dd>${escape(serverUrl)}</dd>
<dt>Master password</dt><dd><div class="line"></div><small>Tulis dengan tangan.</small></dd></dl>
<p><small>${escape(appName)}</small></p></body></html>`
}
