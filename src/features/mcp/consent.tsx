import type { Child } from 'hono/jsx'
import { APP_NAME, navLabel, you } from '@/app.config'
import type { ConsentLine } from '@/server/tools'
import { LANG, t } from '@/locale'

// The two pages of /oauth/authorize: the consent and a plain notice. Server-rendered outside the SPA, with no token in
// the page (the form carries only the one-time nonce of this consent) and no request to another site (system fonts).
// The one inline script only stops a second click: the first decision spends the consent, so a second submit would
// show an expiry page although the first one worked. Colors and radii follow src/ui/style.css.

const css = `*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:1.25rem;font:16px/1.55 'DM Sans',system-ui,-apple-system,'Segoe UI',sans-serif;background:#fafbf9;color:#262c29;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:28rem;background:#fff;border:1px solid #e0e6dc;border-radius:.875rem;padding:1.75rem}
h1{margin:0 0 1.25rem;font-size:1.375rem;line-height:1.3;font-weight:650;letter-spacing:-.01em}
p{margin:0 0 1rem}
.muted{color:#667361;font-size:.875rem}
dl{margin:0 0 1.25rem;display:grid;grid-template-columns:auto 1fr;gap:.35rem 1rem;font-size:.9375rem}
dt{color:#667361}
dd{margin:0;min-width:0;overflow-wrap:anywhere}
dd.origin{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.875rem}
h2{margin:0 0 .5rem;font-size:.9375rem;font-weight:600}
ul{margin:0 0 1.25rem;padding:0;list-style:none;display:grid;gap:.5rem}
li{padding:.5rem .75rem;border-left:3px solid #296c4e;background:#f2f5ef;border-radius:0 .5rem .5rem 0}
li.write{border-left-color:#a35a00;background:#fbf3e6}
form{display:flex;flex-direction:column;gap:.6rem;margin-top:1.5rem}
button{font:inherit;font-weight:550;min-height:2.75rem;padding:.55rem 1.25rem;border-radius:.5rem;border:1px solid #296c4e;background:#fff;color:#296c4e;cursor:pointer}
button[value=approve]{background:#296c4e;color:#fff}
button:hover{filter:brightness(.95)}
button:focus-visible,a:focus-visible{outline:3px solid #5fb988;outline-offset:2px}
form[aria-busy] button{opacity:.65;cursor:progress}
a{color:#296c4e}
@media (min-width:30rem){form{flex-direction:row;justify-content:flex-end}}
@media (prefers-color-scheme:dark){body{background:#121513;color:#e7ece4}main{background:#1a1f1c;border-color:#2a322d}.muted,dt{color:#9aa896}li{background:#222a25}li.write{background:#2e261a;border-left-color:#e0a35a}button{background:transparent;color:#5fb988;border-color:#5fb988}button[value=approve]{background:#5fb988;color:#121513}a{color:#5fb988}}`

const script = `document.addEventListener('submit',function(e){var f=e.target;if(f.dataset.sent){e.preventDefault();return}f.dataset.sent='1';f.setAttribute('aria-busy','true');if(e.submitter)e.submitter.textContent=${JSON.stringify(t('Memproses…'))}})`

function Frame({ title, children }: { title: string; children: Child }) {
  return (
    <html lang={LANG}>
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <meta name="color-scheme" content="light dark" />
        <title>{title}</title>
        <style dangerouslySetInnerHTML={{ __html: css }} />
      </head>
      <body><main>{children}</main><script dangerouslySetInnerHTML={{ __html: script }} /></body>
    </html>
  )
}

/** `lines` come from `consentLines`: what each plugin's tools may do, in that plugin's words. */
export type ConsentProps = { nonce: string; client: string; redirectOrigin: string; lines: ConsentLine[]; account: string }

export function ConsentPage({ nonce, client, redirectOrigin, lines, account }: ConsentProps) {
  return (
    <Frame title={t('Izinkan akses')}>
      <h1>{you('Izinkan {client} memakai akun Anda?', 'Izinkan {client} memakai akunmu?', { client })}</h1>
      <dl>
        <dt>{t('Kembali ke')}</dt><dd class="origin">{redirectOrigin}</dd>
        <dt>{t('Akun')}</dt><dd>{t('{account} di {app}', { account, app: APP_NAME })}</dd>
      </dl>
      <h2>{t('Yang bisa dilakukan aplikasi ini')}</h2>
      <ul>{lines.map(line => <li class={line.scope === 'mcp:write' ? 'write' : undefined}>{line.text}</li>)}</ul>
      <p class="muted">{you('Hak akses akun Anda tetap berlaku. Anda bisa mencabut akses kapan saja di', 'Hak akses akunmu tetap berlaku. Kamu bisa mencabut akses kapan saja di')} <a href="/app/mcp">{navLabel('/app/mcp', t('Koneksi MCP'))}</a>.</p>
      <form method="post" action="/oauth/authorize">
        <input type="hidden" name="nonce" value={nonce} />
        <button type="submit" name="decision" value="deny">{t('Tolak')}</button>
        <button type="submit" name="decision" value="approve">{t('Izinkan')}</button>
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
