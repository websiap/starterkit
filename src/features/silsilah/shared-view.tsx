import type { Child } from 'hono/jsx'
import type { SharedName } from './contract'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' })

// The public stylesheet has no form fields or lists. Its colors, and the sizes of the app's inputs and rows.
const STYLE = `.shared{max-width:42rem;margin:0 auto;padding:48px 0}
.shared h2{font-size:15px;margin:0 0 8px}
.shared section{margin-top:28px}
.shared-search{display:flex;gap:8px;margin:0 0 16px}
.shared-search input{flex:1;min-width:0;height:44px;padding:0 14px;border:1px solid var(--border);border-radius:7px;background:#fff;color:inherit;font:inherit;font-size:16px}
.shared-search input::placeholder{color:var(--muted);opacity:1}
.shared-search .button{height:44px;border:0;font-family:inherit;cursor:pointer}
.shared-search :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.shared-list{list-style:none;margin:0;padding:0;overflow:hidden;border:1px solid var(--border);border-radius:10px;background:#fff}
.shared-list li+li{border-top:1px solid var(--border)}
.shared-list a{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 12px;min-height:44px;padding:10px 14px;overflow-wrap:anywhere}
.shared-list a:hover{background:#f2f5ef}
.shared-list a:focus-visible{outline-offset:-2px}
.shared-list span,.shared .shared-note{color:var(--muted);font-size:13px}
.shared .shared-note{margin:0 0 12px;line-height:1.6}
.shared-back{display:inline-block;margin-top:20px;padding:10px 0;color:var(--accent);font-weight:600}
.shared-list~.shared-note,.shared-back~.shared-note{margin-top:28px}`

/** The frame of a shared page: nothing that identifies the visitor, and a notice of when the link stops working. */
export const SharedFrame = ({ title, expiresAt, children }: { title: string; expiresAt: string; children: Child }) => (
  <main class="hero shared">
    <style dangerouslySetInnerHTML={{ __html: STYLE }} />
    <p class="eyebrow">TAUTAN BACA-SAJA</p>
    <h1>{title}</h1>
    {children}
    <p class="shared-note">Tautan ini berlaku sampai {date.format(new Date(expiresAt))}. Tahun hanya ditampilkan untuk orang yang sudah wafat.</p>
  </main>
)

const NameLink = ({ token, person }: { token: string; person: SharedName }) => (
  <a href={`/s/${token}/${person.id}`}>{person.name}{person.years ? <span> ({person.years})</span> : null}</a>
)

export const Names = ({ token, people }: { token: string; people: SharedName[] }) => people.length ? (
  <ul class="shared-list">{people.map((person) => <li><NameLink person={person} token={token} /></li>)}</ul>
) : null

export const NameList = ({ token, label, people }: { token: string; label: string; people: SharedName[] }) => people.length ? (
  <section>
    <h2>{label}</h2>
    <Names people={people} token={token} />
  </section>
) : null
