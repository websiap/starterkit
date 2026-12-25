import type { Child } from 'hono/jsx'
import { createElement } from 'hono/jsx'
import { installPath } from '../contract'
import { APP_ICONS, DEFAULT_ICON, isAppIcon, type IconNode } from '../icons'
import type { SiteInfo } from '../site'
import { GLYPHS, type GlyphName } from './glyphs'

// What every page of the public website shares: icons, header, footer, and the WhatsApp help. Server-rendered, no
// script; styles in landing.css. A part an admin has not filled in (site.ts) is left out, never shown empty.

export type Site = {
  title: string
  logo?: string
  signedIn: boolean
  /** Members sign in with Google only (`auth.loginMode`), so there is no signup form and no password. */
  googleOnly: boolean
  /** New accounts are allowed (`auth.publicSignup`). */
  signupOpen: boolean
  info: SiteInfo
}

const Svg = ({ node, size }: { node: IconNode; size: number }) =>
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {node.map(([tag, { key: _key, ...attributes }]) => createElement(tag, attributes))}
  </svg>

/** An icon an admin chose for an app or a tag. */
export const Icon = ({ icon, size = 24 }: { icon: string; size?: number }) => <Svg node={APP_ICONS[isAppIcon(icon) ? icon : DEFAULT_ICON].node} size={size} />
export const Glyph = ({ name, size = 20 }: { name: GlyphName; size?: number }) => <Svg node={GLYPHS[name]} size={size} />

/**
 * Pulls a comma or full stop back toward the word before it. Plus Jakarta Sans sets them with a wide left side
 * bearing (about 0.11em), which reads as a stray space at heading sizes.
 */
export const tight = (text: string) => text.split(/([,.])/).map(part => part === ',' || part === '.' ? <span class="punct">{part}</span> : part)

export const appHref = (usecase: string) => `/aplikasi/${usecase}`
/** Where "Pasang" leads: the installer with the app chosen, through the login page for a visitor. */
export const installHref = (usecase: string, signedIn: boolean) => {
  const target = installPath(usecase)
  return signedIn ? target : `/login?next=${encodeURIComponent(target)}`
}

const whatsappHref = (help: NonNullable<SiteInfo['help']>, app?: string) =>
  `https://wa.me/${help.number}?text=${encodeURIComponent(help.message.replaceAll('{aplikasi}', app ?? 'aplikasi WebSIAP'))}`

/** The question on WhatsApp as a plain link, or nothing while the help is off. */
export const AskLink = ({ site: { info: { help } }, app }: { site: Site; app?: string }) =>
  help ? <a class="tautan-wa" href={whatsappHref(help, app)} target="_blank" rel="noopener"><Glyph name="message-circle" size={18} />Tanya lewat WhatsApp</a> : null

/** The WhatsApp block, or nothing while the help is off. */
export function Help({ site: { info: { help } }, title, app, children }: { site: Site; title: string; app?: string; children?: Child }) {
  if (!help) return null
  return <section class="section" aria-labelledby="bantuan-judul">
    <div class="bantuan">
      <div>
        <h2 id="bantuan-judul">{title}</h2>
        <p>{children ?? 'Kami menemani pemasangan lewat WhatsApp, sementara ini gratis. Anda tetap menekan tombolnya sendiri: kami tidak meminta kata sandi atau kode masuk Anda.'}</p>
        {help.hours && <p>Kami membalas pada {help.hours}.</p>}
      </div>
      <a class="button button-wa" href={whatsappHref(help, app)} target="_blank" rel="noopener"><Glyph name="message-circle" />Tanya lewat WhatsApp</a>
    </div>
  </section>
}

export function Section({ id, title, lede, className = 'section', children }: { id: string; title: string; lede?: Child; className?: string; children?: Child }) {
  return <section id={id} class={className} aria-labelledby={`${id}-judul`}>
    <div class="section-head"><h2 id={`${id}-judul`}>{title}</h2>{lede && <p>{lede}</p>}</div>
    {children}
  </section>
}

export const Facts = ({ rows }: { rows: ([term: string, text: Child] | false | null)[] }) =>
  <dl class="butir">{rows.map(row => row && <div><dt>{row[0]}</dt><dd>{row[1]}</dd></div>)}</dl>

export const Steps = ({ steps }: { steps: ([title: string, text: Child] | false | null)[] }) =>
  <ol class="langkah">{steps.map(step => step && <li><h3>{step[0]}</h3><p>{step[1]}</p></li>)}</ol>

export const Points = ({ icon = 'check', className = '', items }: { icon?: GlyphName; className?: string; items: string[] }) =>
  <ul class={`centang ${className}`}>{items.map(item => <li><Glyph name={icon} />{item}</li>)}</ul>

/** A link to another site, opened beside this one. */
export const Out = ({ href, children }: { href: string; children?: Child }) => <a href={href} target="_blank" rel="noopener">{children}</a>

/** The header and footer around a page. */
export function Frame({ site, children }: { site: Site; children?: Child }) {
  const { title, logo, info } = site
  const mark = (width: number, height: number) => logo || title.toLowerCase() !== 'websiap'
    ? <><img src={logo ?? '/brand/icon-websiap.svg'} alt="" height={height - 4} />{title}</>
    : <img class="wordmark" src="/brand/logo-websiap.svg" alt="WebSIAP" width={width} height={height} />
  return <div class="lp">
    <a class="skip" href="#isi">Lewati ke isi</a>
    <header class="bar">
      <a class="mark" href="/" aria-label={`${title}, beranda`}>{mark(151, 32)}</a>
      <nav class="bar-nav" aria-label="Navigasi utama">
        <a href="/#aplikasi">Aplikasi</a>
        <a href="/kenapa-cloudflare">Kenapa Cloudflare</a>
        <a href="/data-anda">Data Anda</a>
        <a href="/#cara">Cara memasang</a>
      </nav>
      <div class="bar-account">
        {site.signedIn ? <a class="button button-small" href="/app">Aplikasi saya</a>
          : site.googleOnly || !site.signupOpen ? <a class="button button-small" href="/login">Masuk</a>
            : <><a class="bar-login" href="/login">Masuk</a><a class="button button-small" href="/signup">Daftar</a></>}
      </div>
    </header>
    <main id="isi">{children}</main>
    <footer class="kaki">
      <div class="kaki-isi">
        <div class="kaki-merek">
          <span class="mark">{mark(132, 28)}</span>
          <p>Aplikasi yang berjalan di akun Cloudflare milik Anda sendiri.</p>
          <AskLink site={site} />
        </div>
        <nav aria-label="Aplikasi"><h2>Aplikasi</h2><ul>
          <li><a href="/#aplikasi">Semua aplikasi</a></li>
          <li><a href="/#cara">Cara memasang</a></li>
        </ul></nav>
        <nav aria-label="Bantuan"><h2>Bantuan</h2><ul>
          <li><a href="/panduan">Panduan</a></li>
          <li><a href="/kenapa-cloudflare">Kenapa Cloudflare</a></li>
          <li><a href="/data-anda">Data Anda</a></li>
          <li><a href="/biaya">Biaya</a></li>
        </ul></nav>
        {(info.about || info.privacy || info.terms) && <nav aria-label="WebSIAP"><h2>WebSIAP</h2><ul>
          {info.about && <li><a href="/tentang">Tentang &amp; Kontak</a></li>}
          {info.privacy && <li><a href="/privasi">Privasi</a></li>}
          {info.terms && <li><a href="/ketentuan">Ketentuan</a></li>}
        </ul></nav>}
      </div>
      <p class="kaki-catatan">WebSIAP bukan bagian dari Cloudflare. Cloudflare adalah merek milik Cloudflare, Inc.</p>
    </footer>
  </div>
}
