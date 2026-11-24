// Made-up family for the prototypes. No real person. The state lives in sessionStorage so edits survive moving
// between pages; index.html resets it. Kinship terms here are a small stand-in for HERITG's kinship.ts resolver.
(() => {
const P = (id, name, gender, born, died, extra = {}) => ({ id, name, gender, born, died: died ?? null, deceased: !!died || !!extra.deceased, version: 1, notes: '', city: '', ...extra })
const SEED = {
  title: 'Silsilah Keluarga Soedarmo',
  people: [
    P('p1', 'Soedarmo', 'male', '1925-03-12', '1994-08-02', { city: 'Klaten', notes: 'Guru SD di Klaten selama 30 tahun.' }),
    P('p2', 'Siti Aminah', 'female', '1930-11-05', '2008-01-19', { city: 'Klaten' }),
    P('p3', 'Darsono', 'male', '1928', '2001-06-30', { precision: 'year', city: 'Boyolali' }),
    P('p4', 'Painem', 'female', '1932', '2015-02-14', { precision: 'year', city: 'Boyolali' }),
    P('p5', 'Bambang Sudarmo', 'male', '1952-07-21', null, { city: 'Yogyakarta' }),
    P('p6', 'Endang Lestari', 'female', '1955-02-02', null, { city: 'Yogyakarta' }),
    P('p7', 'Sri Wahyuni', 'female', '1955-09-17', null, { city: 'Surakarta' }),
    P('p8', 'Hendra Gunawan', 'male', '1950-04-04', '2019-12-01', { city: 'Surakarta' }),
    P('p9', 'Agus Santoso', 'male', '1960-01-30', null, { city: 'Semarang' }),
    P('p10', 'Ratna Dewi', 'female', '1963-05-08', null, { city: 'Semarang' }),
    P('p11', 'Dimas Pratama', 'male', '1980-10-10', null, { city: 'Jakarta Selatan', photo: '#296c4e' }),
    P('p12', 'Ayu Kartika', 'female', '1983-03-03', null, { city: 'Jakarta Selatan', photo: '#be185d' }),
    P('p13', 'Rina Sari', 'female', '1984-12-24', null, { city: 'Bandung' }),
    P('p14', 'Fajar Nugroho', 'male', '1978-06-15', null, { city: 'Surabaya' }),
    P('p15', 'Maya Putri', 'female', '1981-08-08', null, { city: 'Surabaya' }),
    P('p16', 'Lestari Wulandari', 'female', '1986-02-20', null, { city: 'Surakarta' }),
    P('p17', 'Yoga Prasetyo', 'male', '1990-09-09', null, { city: 'Semarang' }),
    P('p18', 'Raka Aditya', 'male', '2010-01-15', null, { city: 'Jakarta Selatan' }),
    P('p19', 'Nadia Putri', 'female', '2014-07-07', null, { city: 'Jakarta Selatan' }),
    P('p20', 'Bima Satria', 'male', '2008-11-11', null, { city: 'Surabaya' }),
  ],
  // [from, to, kind, subtype, marriage]
  rels: [
    ['p1', 'p2', 'partner', 'spouse', '1950-06-01'], ['p3', 'p4', 'partner', 'spouse'],
    ['p1', 'p5', 'parent', 'biologicalParent'], ['p2', 'p5', 'parent', 'biologicalParent'],
    ['p1', 'p7', 'parent', 'biologicalParent'], ['p2', 'p7', 'parent', 'biologicalParent'],
    ['p1', 'p9', 'parent', 'biologicalParent'], ['p2', 'p9', 'parent', 'biologicalParent'],
    ['p3', 'p6', 'parent', 'biologicalParent'], ['p4', 'p6', 'parent', 'biologicalParent'],
    ['p5', 'p6', 'partner', 'spouse', '1977-05-14'], ['p8', 'p7', 'partner', 'spouse', '1976-09-01'], ['p9', 'p10', 'partner', 'spouse', '1988-02-10'],
    ['p5', 'p11', 'parent', 'biologicalParent'], ['p6', 'p11', 'parent', 'biologicalParent'],
    ['p5', 'p13', 'parent', 'biologicalParent'], ['p6', 'p13', 'parent', 'biologicalParent'],
    ['p8', 'p14', 'parent', 'biologicalParent'], ['p7', 'p14', 'parent', 'biologicalParent'],
    ['p8', 'p16', 'parent', 'biologicalParent'], ['p7', 'p16', 'parent', 'biologicalParent'],
    ['p9', 'p17', 'parent', 'biologicalParent'], ['p10', 'p17', 'parent', 'adoptiveParent'],
    ['p11', 'p12', 'partner', 'spouse', '2008-04-19'], ['p14', 'p15', 'partner', 'spouse', '2006-10-02'],
    ['p11', 'p18', 'parent', 'biologicalParent'], ['p12', 'p18', 'parent', 'biologicalParent'],
    ['p11', 'p19', 'parent', 'biologicalParent'], ['p12', 'p19', 'parent', 'biologicalParent'],
    ['p14', 'p20', 'parent', 'biologicalParent'], ['p15', 'p20', 'parent', 'biologicalParent'],
  ].map(([from, to, kind, subtype, marriage], i) => ({ id: 'r' + (i + 1), from, to, kind, subtype, marriage: marriage || null, version: 1 })),
  // Positions for the Full view: column (in card widths) per person; the row is the generation.
  cols: { p3: -1, p4: 0, p1: 2.5, p2: 3.5, p6: 0, p5: 1, p7: 2.5, p8: 3.5, p9: 5, p10: 6, p12: -0.5, p11: 0.5, p13: 1.5, p14: 3, p15: 4, p16: 5, p17: 6.5, p18: -0.5, p19: 0.5, p20: 3.5 },
  accounts: [
    { id: 'u1', name: 'Dimas Pratama', username: 'dimas', role: 'admin', canEdit: true, person: 'p11', google: true },
    { id: 'u2', name: 'Rina Sari', username: 'rina', role: 'member', canEdit: true, person: 'p13', google: true },
    { id: 'u3', name: 'Bambang Sudarmo', username: 'bambang', role: 'member', canEdit: false, person: 'p5' },
    { id: 'u4', name: 'Fajar Nugroho', username: 'fajar', role: 'member', canEdit: true, person: 'p14', google: true },
    { id: 'u5', name: 'Maya Putri', username: 'maya', role: 'member', canEdit: false, person: null, google: true },
  ],
  changes: [
    { at: '2026-11-24 09:12', user: 'Rina Sari', action: 'update', entity: 'person', id: 'p16', summary: 'Mengubah kota Lestari Wulandari menjadi Surakarta' },
    { at: '2026-11-23 20:40', user: 'Fajar Nugroho', action: 'create', entity: 'person', id: 'p20', summary: 'Menambahkan Bima Satria sebagai anak Fajar Nugroho' },
    { at: '2026-11-23 20:38', user: 'Fajar Nugroho', action: 'create', entity: 'relationship', id: 'r30', summary: 'Menghubungkan Maya Putri sebagai orang tua Bima Satria' },
    { at: '2026-11-22 16:05', user: 'Dimas Pratama', action: 'update', entity: 'person', id: 'p1', summary: 'Menambahkan catatan untuk Soedarmo' },
    { at: '2026-11-22 15:50', user: 'Dimas Pratama', action: 'update', entity: 'relationship', id: 'r23', summary: 'Mengubah hubungan Ratna Dewi → Yoga Prasetyo menjadi orang tua angkat' },
    { at: '2026-11-21 10:00', user: 'Dimas Pratama', action: 'import', entity: 'tree', id: null, summary: 'Mengimpor keluarga-soedarmo.heritg: 19 orang, 29 hubungan, 2 foto' },
  ],
  revision: 57,
}

const KEY = 'silsilah-proto-v1'
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) } catch { return null } }
const S = load() || structuredClone(SEED)
const save = () => sessionStorage.setItem(KEY, JSON.stringify(S))
const reset = () => { sessionStorage.removeItem(KEY); Object.keys(localStorage).filter((k) => k.startsWith('silsilah-proto')).forEach((k) => localStorage.removeItem(k)) }

const byId = (id) => S.people.find((p) => p.id === id)
const parentsOf = (id) => S.rels.filter((r) => r.kind === 'parent' && r.to === id).map((r) => r.from)
const childrenOf = (id) => S.rels.filter((r) => r.kind === 'parent' && r.from === id).map((r) => r.to)
const partnersOf = (id) => S.rels.filter((r) => r.kind === 'partner' && (r.from === id || r.to === id)).map((r) => (r.from === id ? r.to : r.from))
const siblingsOf = (id) => {
  const ps = parentsOf(id)
  const viaParents = ps.flatMap(childrenOf)
  const direct = S.rels.filter((r) => r.kind === 'sibling' && (r.from === id || r.to === id)).map((r) => (r.from === id ? r.to : r.from))
  return [...new Set([...viaParents, ...direct])].filter((x) => x !== id)
}
const relBetween = (a, b, kind) => S.rels.find((r) => r.kind === kind && ((r.from === a && r.to === b) || (kind !== 'parent' && r.from === b && r.to === a)))
const year = (d) => (d ? d.slice(0, 4) : '')
const life = (p) => p.born || p.died ? `${year(p.born) || '?'}–${p.deceased ? year(p.died) || '?' : ''}` : ''
const initials = (name) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
const older = (a, b) => (a.born || '9999') < (b.born || '9999')
const DATE = (d, prec) => {
  if (!d) return '—'
  if (prec === 'year' || d.length === 4) return d.slice(0, 4)
  const [y, m, day] = d.split('-'); const M = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
  return prec === 'month' ? `${M[+m - 1]} ${y}` : `${+day} ${M[+m - 1]} ${y}`
}
const SUBTYPES = {
  parent: [['biologicalParent', 'Kandung'], ['adoptiveParent', 'Angkat'], ['fosterParent', 'Asuh'], ['guardian', 'Wali'], ['stepParent', 'Tiri']],
  partner: [['spouse', 'Suami/istri'], ['partner', 'Pasangan'], ['formerSpouse', 'Mantan suami/istri'], ['formerPartner', 'Mantan pasangan']],
  sibling: [['sibling', 'Kandung'], ['halfSibling', 'Seayah/seibu'], ['adoptiveSibling', 'Angkat'], ['fosterSibling', 'Asuh'], ['stepSibling', 'Tiri']],
}
const subtypeLabel = (s) => Object.values(SUBTYPES).flat().find(([k]) => k === s)?.[1] || s

// --- Kinship (stand-in). Finds the closest common ancestor, then names the pair (up, down) per terminology. ---
const TERMS = {
  id: { name: 'Indonesia', father: 'Ayah', mother: 'Ibu', gf: 'Kakek', gm: 'Nenek', ggp: 'Buyut', son: 'Anak', dau: 'Anak', grand: 'Cucu', ggrand: 'Cicit',
    oBro: 'Kakak', oSis: 'Kakak', yBro: 'Adik', ySis: 'Adik', uncle: () => 'Paman', aunt: () => 'Bibi', niece: 'Keponakan', cousin: 'Sepupu',
    husband: 'Suami', wife: 'Istri', fil: 'Mertua', mil: 'Mertua', inlawChild: 'Menantu', sibInlaw: 'Ipar' },
  'jv-yogyakarta': { name: 'Jawa (Yogyakarta)', father: 'Bapak', mother: 'Ibu', gf: 'Mbah Kakung', gm: 'Mbah Putri', ggp: 'Mbah Buyut', son: 'Anak', dau: 'Anak', grand: 'Putu', ggrand: 'Buyut',
    oBro: 'Mas', oSis: 'Mbak', yBro: 'Adhik', ySis: 'Adhik', uncle: (o) => (o ? 'Pakdhe' : 'Paklik'), aunt: (o) => (o ? 'Budhe' : 'Bulik'), niece: 'Ponakan', cousin: 'Nak-sanak',
    husband: 'Bojo (garwa)', wife: 'Bojo (garwa)', fil: 'Maratuwa', mil: 'Maratuwa', inlawChild: 'Mantu', sibInlaw: 'Ipe' },
  'su-priangan': { name: 'Sunda (Priangan)', father: 'Bapa', mother: 'Indung', gf: 'Aki', gm: 'Nini', ggp: 'Buyut', son: 'Anak', dau: 'Anak', grand: 'Incu', ggrand: 'Buyut',
    oBro: 'Akang (lanceuk)', oSis: 'Teteh (lanceuk)', yBro: 'Adi', ySis: 'Adi', uncle: (o) => (o ? 'Ua' : 'Paman'), aunt: (o) => (o ? 'Ua' : 'Bibi'), niece: 'Alo', cousin: 'Saudara misan',
    husband: 'Salaki', wife: 'Pamajikan', fil: 'Mitoha', mil: 'Mitoha', inlawChild: 'Minantu', sibInlaw: 'Adi beuteung/lanceuk beuteung' },
  'bbc-toba': { name: 'Batak Toba', father: 'Amang', mother: 'Inang', gf: 'Ompung doli', gm: 'Ompung boru', ggp: 'Ompung', son: 'Anak', dau: 'Boru', grand: 'Pahompu', ggrand: 'Nini',
    oBro: 'Haha', oSis: 'Ito', yBro: 'Anggi', ySis: 'Ito', uncle: (o, side) => (side === 'mother' ? 'Tulang' : o ? 'Amangtua' : 'Amanguda'), aunt: (o, side) => (side === 'father' ? 'Namboru' : o ? 'Inangtua' : 'Inanguda'), niece: 'Bere', cousin: 'Sepupu',
    husband: 'Amanta', wife: 'Inanta', fil: 'Simatua', mil: 'Simatua', inlawChild: 'Parumaen/Hela', sibInlaw: 'Lae/Eda' },
}
function ancestorsWithDepth(id) {
  const out = new Map([[id, { d: 0, via: null }]]); const q = [id]
  while (q.length) { const x = q.shift(); for (const p of parentsOf(x)) if (!out.has(p)) { out.set(p, { d: out.get(x).d + 1, via: out.get(x).d === 0 ? p : out.get(x).via }); q.push(p) } }
  return out
}
function bloodTerm(me, other, T) {
  if (me === other) return 'Saya'
  const A = ancestorsWithDepth(me), B = ancestorsWithDepth(other)
  let best = null
  for (const [k, a] of A) if (B.has(k)) { const b = B.get(k); if (!best || a.d + b.d < best.a.d + best.b.d) best = { k, a, b } }
  if (!best) return null
  const up = best.a.d, down = best.b.d, o = byId(other), m = byId(me), male = o.gender === 'male'
  if (down === 0) return up === 1 ? (male ? T.father : T.mother) : up === 2 ? (male ? T.gf : T.gm) : T.ggp
  if (up === 0) return down === 1 ? (male ? T.son : T.dau) : down === 2 ? T.grand : T.ggrand
  if (up === 1 && down === 1) return older(o, m) ? (male ? T.oBro : T.oSis) : (male ? T.yBro : T.ySis)
  if (up === 2 && down === 1) {
    const parent = byId(best.a.via); const side = parent.gender === 'male' ? 'father' : 'mother'
    return male ? T.uncle(older(o, parent), side) : T.aunt(older(o, parent), side)
  }
  if (up === 1 && down === 2) return T.niece
  if (up === 2 && down === 2) return T.cousin
  return null
}
function kinship(me, other, termKey) {
  const T = TERMS[termKey] || TERMS.id
  if (!me || !byId(me) || !byId(other)) return null
  const blood = bloodTerm(me, other, T)
  if (blood) return blood
  const o = byId(other), male = o.gender === 'male'
  if (partnersOf(me).includes(other)) return male ? T.husband : T.wife
  for (const x of partnersOf(other)) { // other married into my blood family
    const t = bloodTerm(me, x, T); if (!t) continue
    if ([T.son, T.dau].includes(t)) return T.inlawChild
    if ([T.oBro, T.oSis, T.yBro, T.ySis].includes(t)) return T.sibInlaw
    const ux = byId(x); const parentOnPath = ancestorsWithDepth(me)
    if (TERMS[termKey]?.uncle && /Paman|Bibi|Pakdhe|Paklik|Budhe|Bulik|Ua|Tulang|Namboru|Amang|Inang/.test(t)) {
      const via = [...parentOnPath].find(([k, v]) => v.d === 1 && siblingsOf(k).includes(x))?.[0]
      const viaP = via ? byId(via) : null
      return male ? T.uncle(viaP ? older(ux, viaP) : true, viaP?.gender === 'male' ? 'father' : 'mother') : T.aunt(viaP ? older(ux, viaP) : true, viaP?.gender === 'male' ? 'father' : 'mother')
    }
    return `${male ? 'Suami' : 'Istri'} ${t.toLowerCase()}`
  }
  for (const x of partnersOf(me)) { // my partner's blood family
    const t = bloodTerm(x, other, TERMS.id); if (!t) continue
    if (t === 'Ayah' || t === 'Ibu') return male ? T.fil : T.mil
    if (t === 'Kakak' || t === 'Adik') return T.sibInlaw
    return `${t} pasangan`
  }
  return 'Kerabat'
}

const pad = (n) => String(n).padStart(2, '0')
/** One write: history row, revision bump, saved. */
const log = (user, action, entity, id, summary) => {
  const d = new Date()
  S.changes.unshift({ at: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`, user, action, entity, id, summary })
  S.revision++; save()
}
const newId = (prefix) => prefix + Math.random().toString(36).slice(2, 8)

window.FAM = { log, newId, S, SEED, save, reset, byId, parentsOf, childrenOf, partnersOf, siblingsOf, relBetween, year, life, initials, DATE, SUBTYPES, subtypeLabel, TERMS, kinship }
})()
