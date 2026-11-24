import type { Child } from 'hono/jsx'
import type { SharedName } from './contract'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' })

/** The frame of a shared page: nothing that identifies the visitor, and a notice of when the link stops working. */
export const SharedFrame = ({ title, expiresAt, children }: { title: string; expiresAt: string; children: Child }) => (
  <main class="hero" style="max-width:42rem;margin:0 auto;text-align:left">
    <p class="eyebrow">TAUTAN BACA-SAJA</p>
    <h1>{title}</h1>
    {children}
    <p style="margin-top:2rem;font-size:0.85rem;opacity:0.7">Tautan ini berlaku sampai {date.format(new Date(expiresAt))}. Tanggal hanya ditampilkan untuk orang yang sudah wafat.</p>
  </main>
)

export const NameLink = ({ token, person }: { token: string; person: SharedName }) => (
  <a href={`/s/${token}/${person.id}`}>{person.name}{person.years ? <span style="opacity:0.7"> ({person.years})</span> : null}</a>
)

export const NameList = ({ token, label, people }: { token: string; label: string; people: SharedName[] }) => people.length ? (
  <section style="margin-top:1.25rem">
    <h2 style="font-size:1rem;margin:0 0 0.25rem">{label}</h2>
    <ul style="margin:0;padding-left:1.25rem">{people.map((person) => <li><NameLink person={person} token={token} /></li>)}</ul>
  </section>
) : null
