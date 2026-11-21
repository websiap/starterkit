// The eight donation form variants (DESIGN §3, PLAN phase 3), shared by the admin preview (app-workspace.html) and the
// public donate page (pub-kampanye.html). Amounts are whole rupiah (IDR exponent 0). The numbers are illustrative; the
// real server recomputes every total, and these previews never submit.
window.FORMS = (() => {
  const cfg = {
    'preset-card': { amounts: '50000,100000,250000,500000,1000000', min: 10000 },
    'preset-list': { amounts: '25000:Sedekah subuh,100000:Satu paket buka puasa,350000:Santunan satu anak,1000000:Beasiswa satu bulan', min: 10000 },
    bebas: { min: 10000, max: 100000000, suggest: 100000 },
    paket: { name: 'Paket santunan', price: 250000 },
    multi: { items: 'Paket sembako:150000,Paket buka puasa:35000,Al-Qur’an & iqro:85000' },
    qurban: { kambing: 2800000, sapi: 3150000 },
    zakat: { gold: 1350000, grain: 6500 },
    fitrah: { price: 40000 },
  }
  const types = [
    { id: 'preset-card', label: 'Nominal pilihan (kartu)' },
    { id: 'preset-list', label: 'Nominal pilihan (daftar berlabel)' },
    { id: 'bebas', label: 'Nominal bebas' },
    { id: 'paket', label: 'Paket (jumlah paket)' },
    { id: 'multi', label: 'Multi paket' },
    { id: 'qurban', label: 'Qurban' },
    { id: 'zakat', label: 'Kalkulator zakat' },
    { id: 'fitrah', label: 'Zakat fitrah' },
  ]
  const rp = (n) => P.rp(n), digits = (s) => P.digits(s)
  const field = (label, key, value, hint = '') => `<div class="space-y-2"><label class="label">${label}</label><input class="input" data-cfg="${key}" value="${value}">${hint ? `<p class="text-xs text-muted-foreground">${hint}</p>` : ''}</div>`

  /** The admin's settings for one variant. */
  function config(type) {
    const c = cfg[type]
    switch (type) {
      case 'preset-card': return field('Nominal pilihan', 'amounts', c.amounts, 'Pisahkan dengan koma.') + field('Minimal nominal lain', 'min', c.min)
      case 'preset-list': return field('Pilihan (nominal:label)', 'amounts', c.amounts, 'Pisahkan dengan koma.') + field('Minimal nominal lain', 'min', c.min)
      case 'bebas': return field('Minimal', 'min', c.min) + field('Maksimal', 'max', c.max) + field('Nominal awal', 'suggest', c.suggest)
      case 'paket': return field('Nama paket', 'name', c.name) + field('Harga per paket', 'price', c.price)
      case 'multi': return field('Paket (nama:harga)', 'items', c.items, 'Pisahkan dengan koma.')
      case 'qurban': return field('Kambing per ekor', 'kambing', c.kambing) + field('Sapi per bagian (1/7)', 'sapi', c.sapi)
      case 'zakat': return field('Harga emas per gram', 'gold', c.gold, 'Nisab = 85 g emas. Diperbarui admin.') + field('Harga gabah per kg', 'grain', c.grain, 'Untuk zakat pertanian.')
      case 'fitrah': return field('Nilai fitrah per jiwa', 'price', c.price)
    }
  }
  function setConfig(type, key, value) { if (key) cfg[type][key] = /^[\d.]+$/.test(value) ? digits(value) : value }

  // ---- donor side
  const state = {}
  const stepper = (key, value, min = 0) => `<div class="inline-flex items-center gap-1 rounded-md border">
    <button type="button" class="btn btn-ghost btn-icon size-8" data-step="${key}" data-by="-1" data-min="${min}" aria-label="Kurangi"><i data-lucide="minus"></i></button>
    <span class="w-8 text-center font-medium tabular-nums">${value}</span>
    <button type="button" class="btn btn-ghost btn-icon size-8" data-step="${key}" data-by="1" aria-label="Tambah"><i data-lucide="plus"></i></button></div>`
  const choice = (on) => `rounded-lg border p-3 text-left text-sm hover:bg-accent ${on ? 'border-primary bg-primary/5 ring-1 ring-primary' : ''}`

  function body(type) {
    const c = cfg[type], s = state[type]
    switch (type) {
      case 'preset-card': {
        const amounts = String(c.amounts).split(',').map(Number).filter(Boolean)
        return `<div class="grid grid-cols-3 gap-2">${amounts.map((n) => `<button type="button" data-pick="${n}" class="${choice(!s.custom && s.pick === n)} text-center font-medium tabular-nums">${n >= 1e6 ? n / 1e6 + ' jt' : n / 1000 + ' rb'}</button>`).join('')}</div>
          <div class="space-y-2"><label class="label">Nominal lain</label><input class="input tabular-nums" inputmode="numeric" data-in="custom" placeholder="Rp" value="${s.custom ? rp(s.custom) : ''}"></div>`
      }
      case 'preset-list': {
        const items = String(c.amounts).split(',').map((x) => x.split(':')).map(([n, l]) => [Number(n), l])
        return `<div class="space-y-2">${items.map(([n, l]) => `<button type="button" data-pick="${n}" class="${choice(!s.custom && s.pick === n)} flex w-full items-center justify-between gap-3"><span>${l || ''}</span><span class="font-medium tabular-nums">${rp(n)}</span></button>`).join('')}</div>
          <div class="space-y-2"><label class="label">Nominal lain</label><input class="input tabular-nums" inputmode="numeric" data-in="custom" placeholder="Rp" value="${s.custom ? rp(s.custom) : ''}"></div>`
      }
      case 'bebas': return `<div class="space-y-2"><label class="label">Nominal donasi</label><input class="input h-11 text-lg tabular-nums" inputmode="numeric" data-in="amount" value="${s.amount ? rp(s.amount) : ''}"><p class="text-xs text-muted-foreground">Minimal ${rp(c.min)}, maksimal ${rp(c.max)}.</p></div>`
      case 'paket': return `<div class="flex items-center justify-between gap-3 rounded-lg border p-3"><div><p class="font-medium">${c.name}</p><p class="text-sm text-muted-foreground">${rp(c.price)} / paket</p></div>${stepper('qty', s.qty, 1)}</div>`
      case 'multi': {
        const items = String(c.items).split(',').map((x) => x.split(':')).map(([l, n]) => [l, Number(n)])
        return `<div class="space-y-2">${items.map(([l, n], i) => `<div class="flex items-center justify-between gap-3 rounded-lg border p-3"><div class="min-w-0"><p class="truncate font-medium">${l}</p><p class="text-sm text-muted-foreground">${rp(n)}</p></div>${stepper('m' + i, s['m' + i] || 0)}</div>`).join('')}</div>`
      }
      case 'qurban': return `<div class="grid grid-cols-2 gap-2">
          <button type="button" data-animal="kambing" class="${choice(s.animal === 'kambing')}"><span class="block font-medium">Kambing</span><span class="block text-muted-foreground">${rp(c.kambing)} / ekor</span></button>
          <button type="button" data-animal="sapi" class="${choice(s.animal === 'sapi')}"><span class="block font-medium">Sapi (1/7)</span><span class="block text-muted-foreground">${rp(c.sapi)} / bagian</span></button></div>
        <div class="flex items-center justify-between gap-3"><span class="text-sm font-medium">Jumlah ${s.animal === 'sapi' ? 'bagian' : 'ekor'}</span>${stepper('qty', s.qty, 1)}</div>
        <div class="space-y-2"><label class="label">Atas nama (pequrban)</label>${Array.from({ length: s.qty }, (_, i) => `<input class="input" data-name="${i}" placeholder="Nama pequrban ${i + 1}" value="${s.names[i] || ''}">`).join('')}</div>`
      case 'zakat': return `<div class="tabs-list w-full">${[['penghasilan', 'Penghasilan'], ['maal', 'Maal'], ['pertanian', 'Pertanian']].map(([k, l]) => `<button type="button" class="tabs-trigger" data-kind="${k}" aria-selected="${s.kind === k}">${l}</button>`).join('')}</div>
        ${s.kind === 'pertanian'
          ? `<div class="space-y-2"><label class="label">Hasil panen (kg gabah)</label><input class="input tabular-nums" inputmode="numeric" data-in="harvest" value="${s.harvest}"></div>
             <div class="space-y-2"><label class="label">Pengairan</label><select class="input" data-in="irrigation"><option value="10" ${s.irrigation === 10 ? 'selected' : ''}>Tadah hujan (10%)</option><option value="5" ${s.irrigation === 5 ? 'selected' : ''}>Irigasi berbiaya (5%)</option></select></div>`
          : `<div class="space-y-2"><label class="label">${s.kind === 'maal' ? 'Harta tersimpan setahun' : 'Penghasilan per bulan'}</label><input class="input tabular-nums" inputmode="numeric" data-in="income" value="${rp(s.income)}"></div>
             <div class="space-y-2"><label class="label">${s.kind === 'maal' ? 'Utang jatuh tempo' : 'Cicilan / utang per bulan'}</label><input class="input tabular-nums" inputmode="numeric" data-in="debt" value="${rp(s.debt)}"></div>`}
        <div class="divide-y rounded-lg border px-3" data-zakat></div>`
      case 'fitrah': return `<div class="flex items-center justify-between gap-3 rounded-lg border p-3"><div><p class="font-medium">Jumlah jiwa</p><p class="text-sm text-muted-foreground">${rp(c.price)} / jiwa</p></div>${stepper('qty', s.qty, 1)}</div>
        <div class="space-y-2"><label class="label">Nama yang ditunaikan</label>${Array.from({ length: s.qty }, (_, i) => `<input class="input" data-name="${i}" placeholder="Nama ${i + 1}" value="${s.names[i] || ''}">`).join('')}</div>`
    }
  }

  /** Total and a message (null total = nothing chosen yet). */
  function compute(type) {
    const c = cfg[type], s = state[type]
    switch (type) {
      case 'preset-card': case 'preset-list': {
        const t = s.custom || s.pick
        return { t, msg: s.custom && s.custom < c.min ? `Minimal ${rp(c.min)}.` : '' }
      }
      case 'bebas': return { t: s.amount, msg: !s.amount ? '' : s.amount < c.min ? `Minimal ${rp(c.min)}.` : s.amount > c.max ? `Maksimal ${rp(c.max)}.` : '' }
      case 'paket': return { t: s.qty * c.price, msg: '' }
      case 'multi': return { t: String(c.items).split(',').reduce((sum, x, i) => sum + (s['m' + i] || 0) * Number(x.split(':')[1]), 0), msg: '' }
      case 'qurban': return { t: s.qty * c[s.animal], msg: '' }
      case 'fitrah': return { t: s.qty * c.price, msg: '' }
      case 'zakat': {
        if (s.kind === 'pertanian') {
          const nisab = 653, zakat = s.harvest >= nisab ? Math.round(s.harvest * c.grain * s.irrigation / 100) : 0
          return { t: zakat, rows: [['Nilai panen', rp(s.harvest * c.grain)], ['Nisab', '653 kg gabah'], [`Zakat ${s.irrigation}%`, rp(zakat)]], msg: zakat ? '' : 'Di bawah nisab: zakat Rp 0. Anda tetap bisa berinfak.' }
        }
        const base = Math.max(0, s.income - s.debt), nisab = s.kind === 'maal' ? 85 * c.gold : Math.round(85 * c.gold / 12)
        const zakat = base >= nisab ? Math.round(base * 0.025) : 0
        return { t: zakat, rows: [['Harta bersih', rp(base)], [`Nisab ${s.kind === 'maal' ? 'tahunan' : 'bulanan'} (85 g emas${s.kind === 'maal' ? '' : ' ÷ 12'})`, rp(nisab)], ['Zakat 2,5%', rp(zakat)]], msg: zakat ? '' : 'Di bawah nisab: zakat Rp 0. Anda tetap bisa berinfak.' }
      }
    }
  }

  function initial(type) {
    return { 'preset-card': { pick: 250000, custom: 0 }, 'preset-list': { pick: 100000, custom: 0 }, bebas: { amount: cfg.bebas.suggest }, paket: { qty: 2 }, multi: { m0: 1 },
      qurban: { animal: 'kambing', qty: 1, names: [] }, zakat: { kind: 'penghasilan', income: 12000000, debt: 1500000, harvest: 1200, irrigation: 10 }, fitrah: { qty: 4, names: [] } }[type]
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
      if (b.dataset.animal) { s.animal = b.dataset.animal; render() }
      if (b.dataset.kind) { s.kind = b.dataset.kind; render() }
    }
    el.oninput = (e) => {
      const i = e.target
      if (i.dataset.name) { s.names[i.dataset.name] = i.value; return }
      const k = i.dataset.in; if (!k) return
      if (k === 'irrigation') s[k] = Number(i.value)
      else if (k === 'harvest') s[k] = digits(i.value)
      else { s[k] = digits(i.value); i.value = s[k] ? rp(s[k]) : '' }
      update()
    }
    el.onchange = el.oninput
    render()
  }

  return { types, config, setConfig, mount, cfg }
})()
