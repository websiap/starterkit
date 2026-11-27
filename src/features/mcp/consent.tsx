import type { Child } from 'hono/jsx'
import type { McpScope } from './contract'

// The two pages of /oauth/authorize: the consent and a plain notice. Server-rendered outside the SPA, with no script and
// no token in the page: the form carries only the one-time nonce of this consent. Deliberately plain; docs/mcp/PLAN.md Task 6
// styles and reviews them in the browser.

const SCOPE_TEXT: Record<McpScope, string> = {
  'mcp:read': 'Membaca catatan dan profil akun Anda.',
  'mcp:write': 'Membuat, mengubah, dan menghapus catatan Anda, termasuk menerbitkannya agar bisa dibaca siapa saja.',
}

const css = `body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#fafbf9;color:#1b211a}
main{max-width:32rem;margin:10vh auto;padding:0 1.25rem}
h1{font-size:1.4rem;line-height:1.3}
form{display:flex;gap:.75rem;margin-top:1.5rem}
button{font:inherit;padding:.6rem 1.1rem;border-radius:.5rem;border:1px solid #296c4e;background:#fff;color:#296c4e;cursor:pointer}
button[value=approve]{background:#296c4e;color:#fff}
button:focus-visible{outline:3px solid #5fb988;outline-offset:2px}
@media (prefers-color-scheme:dark){body{background:#121513;color:#e7ece4}button{background:#121513;color:#5fb988;border-color:#5fb988}button[value=approve]{background:#5fb988;color:#121513}}`

function Frame({ title, children }: { title: string; children: Child }) {
  return (
    <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title}</title>
        <style dangerouslySetInnerHTML={{ __html: css }} />
      </head>
      <body><main>{children}</main></body>
    </html>
  )
}

export type ConsentProps = { nonce: string; client: string; redirectOrigin: string; scopes: McpScope[]; account: string }

export function ConsentPage({ nonce, client, redirectOrigin, scopes, account }: ConsentProps) {
  return (
    <Frame title="Izinkan akses">
      <h1>Izinkan akses ke akun Anda?</h1>
      <p><strong>{client}</strong> ({redirectOrigin}) ingin bertindak atas nama <strong>{account}</strong> dengan izin berikut:</p>
      <ul>{scopes.map(scope => <li>{SCOPE_TEXT[scope]}</li>)}</ul>
      <p>Hak akses akun Anda saat ini tetap berlaku. Anda dapat mencabut akses kapan saja di halaman Koneksi MCP.</p>
      <form method="post" action="/oauth/authorize">
        <input type="hidden" name="nonce" value={nonce} />
        <button type="submit" name="decision" value="deny">Tolak</button>
        <button type="submit" name="decision" value="approve">Izinkan</button>
      </form>
    </Frame>
  )
}

export function NoticePage({ title, message }: { title: string; message: string }) {
  return (
    <Frame title={title}>
      <h1>{title}</h1>
      <p>{message}</p>
    </Frame>
  )
}
