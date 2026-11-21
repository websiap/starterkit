// The eight donation form variants (DESIGN §3, PLAN phase 3), shared by the admin editor and preview
// (app-workspace.html) and the public donate page (pub-kampanye.html). Amounts are whole rupiah (IDR exponent 0). The
// numbers are illustrative; the real server recomputes every total, and these previews never submit.
window.FORMS = (() => {
  // Each variant's settings as structured rows (the editor adds, removes and reorders them).
  const cfg = {
    'preset-card': { amounts: [{ n: 50000 }, { n: 100000 }, { n: 250000, pop: true }, { n: 500000 }, { n: 1000000 }], other: true, min: 10000, max: 100000000 },
    'preset-list': { amounts: [{ n: 25000, l: 'Sedekah subuh' }, { n: 100000, l: 'Satu paket buka puasa', pop: true }, { n: 350000, l: 'Santunan satu anak' }, { n: 1000000, l: 'Beasiswa satu bulan' }], other: true, min: 10000, max: 100000000 },
    bebas: { min: 10000, max: 100000000, suggest: 100000 },
    paket: { name: 'Paket santunan', price: 250000, unit: 'paket', max: 20 },
    multi: { items: [{ l: 'Paket sembako', n: 150000 }, { l: 'Paket buka puasa', n: 35000 }, { l: 'Al-Qur’an & iqro', n: 85000 }], max: 20 },
    qurban: { animals: [{ l: 'Kambing', n: 2800000, share: '1' }, { l: 'Sapi', n: 3150000, share: '1/7' }] },
    zakat: { gold: 1350000, grain: 6500, kinds: ['penghasilan', 'maal', 'perdagangan', 'emas', 'pertanian'] },
    fitrah: { price: 40000, max: 20 },
  }
  const types = [
    { id: 'preset-card', label: 'Nominal pilihan', icon: 'layout-grid', desc: 'Tombol nominal dalam kotak, plus nominal lain.' },
    { id: 'preset-list', label: 'Nominal berlabel', icon: 'list', desc: 'Daftar nominal dengan keterangan, misal “santunan satu anak”.' },
    { id: 'bebas', label: 'Nominal bebas', icon: 'pencil-line', desc: 'Donatur mengetik sendiri nominalnya.' },
    { id: 'paket', label: 'Paket', icon: 'package', desc: 'Satu paket berharga tetap, donatur memilih jumlahnya.' },
    { id: 'multi', label: 'Multi paket', icon: 'boxes', desc: 'Beberapa paket sekaligus, masing-masing dengan jumlahnya.' },
    { id: 'qurban', label: 'Qurban', icon: 'beef', desc: 'Pilih hewan dan bagian, isi nama pequrban.' },
    { id: 'zakat', label: 'Kalkulator zakat', icon: 'calculator', desc: 'Menghitung zakat dari harta, dengan nisab.' },
    { id: 'fitrah', label: 'Zakat fitrah', icon: 'wheat', desc: 'Nilai per jiwa dikali jumlah jiwa.' },
  ]
  const ZAKAT = {
    penghasilan: { label: 'Penghasilan', a: 'Penghasilan per bulan', b: 'Cicilan / kebutuhan pokok per bulan', monthly: true },
    maal: { label: 'Maal', a: 'Harta tersimpan setahun', b: 'Utang jatuh tempo' },
    perdagangan: { label: 'Perdagangan', a: 'Aset lancar dan keuntungan setahun', b: 'Utang dagang jatuh tempo' },
    perusahaan: { label: 'Perusahaan', a: 'Aset lancar perusahaan', b: 'Kewajiban lancar' },
    emas: { label: 'Emas', grams: true },
    pertanian: { label: 'Pertanian', farm: true },
  }
  const rp = (n) => P.rp(n), digits = (s) => P.digits(s)
  const short = (n) => (n >= 1e6 ? n / 1e6 + ' jt' : n / 1000 + ' rb')

  // ---- donor side
  const state = {}
  const stepper = (key, value, min = 0) => `<div class="inline-flex items-center gap-1 rounded-md border">
    <button type="button" class="btn btn-ghost btn-icon size-8" data-step="${key}" data-by="-1" data-min="${min}" aria-label="Kurangi"><i data-lucide="minus"></i></button>
    <span class="w-8 text-center font-medium tabular-nums">${value}</span>
    <button type="button" class="btn btn-ghost btn-icon size-8" data-step="${key}" data-by="1" aria-label="Tambah"><i data-lucide="plus"></i></button></div>`
  const choice = (on) => `rounded-lg border p-3 text-left text-sm hover:bg-accent ${on ? 'border-primary bg-primary/5 ring-1 ring-primary' : ''}`
  const pop = (on) => (on ? '<span class="badge badge-secondary mt-1 text-[10px]">Sering dipilih</span>' : '')
  const other = (c, s) => (c.other ? `<div class="space-y-2"><label class="label">Nominal lain</label><input class="input tabular-nums" inputmode="numeric" data-in="custom" placeholder="Rp" value="${s.custom ? rp(s.custom) : ''}"></div>` : '')

  function body(type) {
    const c = cfg[type], s = state[type]
    switch (type) {
      case 'preset-card':
        return `<div class="grid grid-cols-3 gap-2">${c.amounts.filter((a) => a.n).map((a) => `<button type="button" data-pick="${a.n}" class="${choice(!s.custom && s.pick === a.n)} flex flex-col items-center font-medium tabular-nums">${short(a.n)}${pop(a.pop)}</button>`).join('')}</div>${other(c, s)}`
      case 'preset-list':
        return `<div class="space-y-2">${c.amounts.filter((a) => a.n).map((a) => `<button type="button" data-pick="${a.n}" class="${choice(!s.custom && s.pick === a.n)} flex w-full items-center justify-between gap-3"><span>${a.l || ''}${a.pop ? ' <span class="badge badge-secondary text-[10px]">Sering dipilih</span>' : ''}</span><span class="font-medium tabular-nums">${rp(a.n)}</span></button>`).join('')}</div>${other(c, s)}`
      case 'bebas': return `<div class="space-y-2"><label class="label">Nominal donasi</label><input class="input h-11 text-lg tabular-nums" inputmode="numeric" data-in="amount" value="${s.amount ? rp(s.amount) : ''}"><p class="text-xs text-muted-foreground">Minimal ${rp(c.min)}, maksimal ${rp(c.max)}.</p></div>`
      case 'paket': return `<div class="flex items-center justify-between gap-3 rounded-lg border p-3"><div><p class="font-medium">${c.name}</p><p class="text-sm text-muted-foreground">${rp(c.price)} / ${c.unit}</p></div>${stepper('qty', s.qty, 1)}</div>`
      case 'multi':
        return `<div class="space-y-2">${c.items.map((it, i) => `<div class="flex items-center justify-between gap-3 rounded-lg border p-3"><div class="min-w-0"><p class="truncate font-medium">${it.l}</p><p class="text-sm text-muted-foreground">${rp(it.n)}</p></div>${stepper('m' + i, s['m' + i] || 0)}</div>`).join('')}</div>`
      case 'qurban': {
        const a = c.animals[s.animal] || c.animals[0], unit = a && a.share === '1' ? 'ekor' : 'bagian'
        return `<div class="grid grid-cols-2 gap-2">${c.animals.map((x, i) => `<button type="button" data-animal="${i}" class="${choice(s.animal === i)}"><span class="block font-medium">${x.l}${x.share === '1' ? '' : ` (${x.share})`}</span><span class="block text-muted-foreground">${rp(x.n)} / ${x.share === '1' ? 'ekor' : 'bagian'}</span></button>`).join('')}</div>
        <div class="flex items-center justify-between gap-3"><span class="text-sm font-medium">Jumlah ${unit}</span>${stepper('qty', s.qty, 1)}</div>
        <div class="space-y-2"><label class="label">Atas nama (pequrban)</label>${Array.from({ length: s.qty }, (_, i) => `<input class="input" data-name="${i}" placeholder="Nama pequrban ${i + 1}" value="${s.names[i] || ''}">`).join('')}</div>`
      }
      case 'zakat': {
        const kinds = c.kinds.length ? c.kinds : ['penghasilan']
        if (!kinds.includes(s.kind)) s.kind = kinds[0]
        const k = ZAKAT[s.kind]
        const fields = k.farm
          ? `<div class="space-y-2"><label class="label">Hasil panen (kg gabah)</label><input class="input tabular-nums" inputmode="numeric" data-in="harvest" value="${s.harvest}"></div>
             <div class="space-y-2"><label class="label">Pengairan</label><select class="input" data-in="irrigation"><option value="10" ${s.irrigation === 10 ? 'selected' : ''}>Tadah hujan (10%)</option><option value="5" ${s.irrigation === 5 ? 'selected' : ''}>Irigasi berbiaya (5%)</option></select></div>`
          : k.grams
            ? `<div class="space-y-2"><label class="label">Emas tersimpan setahun (gram)</label><input class="input tabular-nums" inputmode="numeric" data-in="grams" value="${s.grams}"></div>`
            : `<div class="space-y-2"><label class="label">${k.a}</label><input class="input tabular-nums" inputmode="numeric" data-in="income" value="${rp(s.income)}"></div>
               <div class="space-y-2"><label class="label">${k.b}</label><input class="input tabular-nums" inputmode="numeric" data-in="debt" value="${rp(s.debt)}"></div>`
        const tabs = kinds.length > 1 ? `<div class="flex flex-wrap gap-1.5">${kinds.map((x) => `<button type="button" data-kind="${x}" class="rounded-full border px-3 py-1 text-sm ${s.kind === x ? 'border-primary bg-primary/5 font-medium text-primary' : 'hover:bg-accent'}">${ZAKAT[x].label}</button>`).join('')}</div>` : ''
        return `${tabs}${fields}<div class="divide-y rounded-lg border px-3" data-zakat></div>`
      }
      case 'fitrah': return `<div class="flex items-center justify-between gap-3 rounded-lg border p-3"><div><p class="font-medium">Jumlah jiwa</p><p class="text-sm text-muted-foreground">${rp(c.price)} / jiwa</p></div>${stepper('qty', s.qty, 1)}</div>
        <div class="space-y-2"><label class="label">Nama yang ditunaikan</label>${Array.from({ length: s.qty }, (_, i) => `<input class="input" data-name="${i}" placeholder="Nama ${i + 1}" value="${s.names[i] || ''}">`).join('')}</div>`
    }
  }

  const range = (c, t) => (!t ? '' : c.min && t < c.min ? `Minimal ${rp(c.min)}.` : c.max && t > c.max ? `Maksimal ${rp(c.max)}.` : '')

  /** Total and a message (null total = nothing chosen yet). */
  function compute(type) {
    const c = cfg[type], s = state[type]
    switch (type) {
      case 'preset-card': case 'preset-list': { const t = s.custom || s.pick; return { t, msg: s.custom ? range(c, s.custom) : '' } }
      case 'bebas': return { t: s.amount, msg: range(c, s.amount) }
      case 'paket': return { t: s.qty * c.price, msg: c.max && s.qty > c.max ? `Maksimal ${c.max} ${c.unit}.` : '' }
      case 'multi': return { t: c.items.reduce((sum, it, i) => sum + (s['m' + i] || 0) * it.n, 0), msg: '' }
      case 'qurban': { const a = c.animals[s.animal] || c.animals[0]; return { t: a ? s.qty * a.n : 0, msg: '' } }
      case 'fitrah': return { t: s.qty * c.price, msg: c.max && s.qty > c.max ? `Maksimal ${c.max} jiwa.` : '' }
      case 'zakat': {
        const k = ZAKAT[s.kind], below = 'Di bawah nisab: zakat Rp 0. Anda tetap bisa berinfak.'
        if (k.farm) {
          const nisab = 653, zakat = s.harvest >= nisab ? Math.round(s.harvest * c.grain * s.irrigation / 100) : 0
          return { t: zakat, rows: [['Nilai panen', rp(s.harvest * c.grain)], ['Nisab', '653 kg gabah'], [`Zakat ${s.irrigation}%`, rp(zakat)]], msg: zakat ? '' : below }
        }
        if (k.grams) {
          const zakat = s.grams >= 85 ? Math.round(s.grams * c.gold * 0.025) : 0
          return { t: zakat, rows: [['Nilai emas', rp(s.grams * c.gold)], ['Nisab', '85 g emas'], ['Zakat 2,5%', rp(zakat)]], msg: zakat ? '' : below }
        }
        const base = Math.max(0, s.income - s.debt), nisab = k.monthly ? Math.round(85 * c.gold / 12) : 85 * c.gold
        const zakat = base >= nisab ? Math.round(base * 0.025) : 0
        return { t: zakat, rows: [['Harta bersih', rp(base)], [`Nisab ${k.monthly ? 'bulanan (85 g emas ÷ 12)' : 'tahunan (85 g emas)'}`, rp(nisab)], ['Zakat 2,5%', rp(zakat)]], msg: zakat ? '' : below }
      }
    }
  }

  function initial(type) {
    return { 'preset-card': { pick: 250000, custom: 0 }, 'preset-list': { pick: 100000, custom: 0 }, bebas: { amount: cfg.bebas.suggest }, paket: { qty: 2 }, multi: { m0: 1 },
      qurban: { animal: 0, qty: 1, names: [] }, zakat: { kind: 'penghasilan', income: 12000000, debt: 1500000, grams: 100, harvest: 1200, irrigation: 10 }, fitrah: { qty: 4, names: [] } }[type]
  }

  /** Renders the donor-facing part of `type` into `el` and keeps `el.total` / `el.error` current. */
  function mount(el, type, onChange = () => {}) {
    state[type] = state[type] || initial(type)
    const s = state[type]
    const render = () => {
      el.innerHTML = body(type) + `<div class="flex items-center justify-between gap-3 border-t pt-3"><span class="text-sm text-muted-foreground">Total donasi</span><span class="text-lg font-semibold tabular-nums" data-total></span></div><p class="text-sm text-destructive" data-msg hidden></p>`
      update(); P.icons()
    }
    const update = () => {
      const r = compute(type)
      el.total = r.t || 0; el.error = r.msg
      el.querySelector('[data-total]').textContent = r.t ? rp(r.t) : '—'
      const m = el.querySelector('[data-msg]'); m.textContent = r.msg; m.hidden = !r.msg
      const z = el.querySelector('[data-zakat]'); if (z) z.innerHTML = r.rows.map(([k, v]) => `<div class="kv"><span>${k}</span><span class="tabular-nums">${v}</span></div>`).join('')
      onChange(el.total, el.error)
    }
    el.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return
      if (b.dataset.pick) { s.pick = Number(b.dataset.pick); s.custom = 0; render() }
      if (b.dataset.step) { const k = b.dataset.step; s[k] = Math.max(Number(b.dataset.min || 0), (s[k] || 0) + Number(b.dataset.by)); render() }
      if (b.dataset.animal) { s.animal = Number(b.dataset.animal); render() }
      if (b.dataset.kind) { s.kind = b.dataset.kind; render() }
    }
    el.oninput = (e) => {
      const i = e.target
      if (i.dataset.name) { s.names[i.dataset.name] = i.value; return }
      const k = i.dataset.in; if (!k) return
      if (k === 'irrigation') s[k] = Number(i.value)
      else if (k === 'harvest' || k === 'grams') s[k] = digits(i.value)
      else { s[k] = digits(i.value); i.value = s[k] ? rp(s[k]) : '' }
      update()
    }
    el.onchange = el.oninput
    render()
  }

  return { types, cfg, ZAKAT, mount }
})()
