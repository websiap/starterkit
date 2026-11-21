// Reports (PLAN phase 7, DESIGN §7): filters, per-currency totals, daily chart, time to pay, payment methods, devices,
// UTM, and per campaign / CS / fundraiser tables. Shared by app-laporan.html (all campaigns) and the campaign
// workspace (scoped to one campaign). Numbers are illustrative and derived from the filters so the page reacts.
window.REPORTS = (() => {
  const CAMPAIGNS = [
    ['Santunan Yatim Ramadhan', 'IDR', 1.0], ['Wakaf Sumur Desa Cikadu', 'IDR', 0.55], ['Qurban 1447 H', 'IDR', 0.8],
    ['Zakat Fitrah 1447 H', 'IDR', 0.35], ['Beasiswa Santri Penghafal', 'IDR', 0.25], ['Bantuan Banjir Kuala Krai', 'MYR', 0.3],
  ]
  const CS = ['Aisyah Putri', 'Bayu Nugroho', 'Citra Lestari']
  const FUNDRAISERS = ['Ust. Hanif (HNF-07)', 'Rina Wulandari (RNW-02)', 'Komunitas Berbagi (KMB-11)', 'Andi Wijaya (ADW-05)']
  const PERIODS = [['30', '30 hari terakhir', 30], ['7', '7 hari terakhir', 7], ['bulan', 'Bulan ini', 22], ['ramadhan', 'Ramadhan 1447 H', 30], ['tahun', 'Tahun ini', 60]]

  const money = (n, cur) => (cur === 'MYR' ? 'RM ' + (n / 100).toLocaleString('ms-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : P.rp(n))
  const pct = (a, b) => (b ? (a / b * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%' : '—')
  // A small deterministic generator, so the same filters always show the same numbers.
  const seeded = (key) => { let h = 2166136261; for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296 }
  const sel = (id, label, options, value) => `<label class="sr-only" for="${id}">${label}</label><select id="${id}" class="input h-9 w-auto" data-f="${id}">${options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`

  function data(f) {
    const r = seeded(JSON.stringify(f)), days = PERIODS.find((p) => p[0] === f.period)[2]
    const camps = CAMPAIGNS.filter(([n, cur]) => cur === f.cur && (f.campaign === 'all' || f.campaign === n))
    const weight = camps.reduce((s, c) => s + c[2], 0) * (f.cs === 'all' ? 1 : 0.35) * (f.fundraiser === 'all' ? 1 : 0.12) * (f.status === 'paid' ? 0.8 : 1)
    const unit = f.cur === 'MYR' ? 5000 : 150000
    const perDay = Array.from({ length: days }, (_, i) => Math.round((8 + 14 * r() + (i % 7 === 4 ? 10 : 0)) * weight))
    const paidCount = perDay.reduce((a, b) => a + b, 0)
    const subs = Math.round(paidCount / (0.72 + r() * 0.1)), waiting = Math.round((subs - paidCount) * 0.45)
    const principal = Math.round(paidCount * unit * (0.85 + r() * 0.3) / 1000) * 1000
    return {
      days: perDay.map((n) => n * unit), paidCount, subs, waiting, waitingAmount: waiting * unit, principal,
      unique: f.cur === 'IDR' ? Math.round(paidCount * 250 * r()) : 0,
      ttp: [['< 1 jam', 34], ['1–6 jam', 27], ['6–24 jam', 21], ['1–3 hari', 12], ['> 3 hari', 6]].map(([l, v]) => [l, Math.round(v * (0.8 + r() * 0.4))]),
      methods: (f.cur === 'IDR' ? [['Transfer manual', 0.48], ['QRIS · Duitku', 0.37], ['POP · Duitku (VA, e-wallet)', 0.15]] : [['Transfer manual', 1]]).map(([l, s]) => [l, Math.round(paidCount * s)]),
      devices: [['Ponsel', 0.81], ['Desktop', 0.16], ['Tablet', 0.03]].map(([l, s]) => [l, Math.round(subs * s)]),
      utm: [['instagram', 'social', 'ramadhan', 0.34], ['whatsapp', 'broadcast', '(kosong)', 0.22], ['facebook', 'cpc', 'yatim-q1', 0.17], ['(langsung)', '—', '—', 0.15], ['google', 'organic', '—', 0.12]]
        .map(([s, m, c, w]) => { const n = Math.round(subs * w); const p = Math.round(n * (0.6 + r() * 0.3)); return [s, m, c, n, p, p * unit] }),
      byCampaign: camps.map(([n, , w]) => { const s = Math.round(subs * w / camps.reduce((a, c) => a + c[2], 0)); const p = Math.round(s * (0.68 + r() * 0.15)); return [n, s, p, p * unit] }),
      byCs: CS.filter((c) => f.cs === 'all' || f.cs === c).map((c, i) => { const s = Math.round(subs * [0.5, 0.33, 0.17][i] * (f.cs === 'all' ? 1 : 2.8)); const p = Math.round(s * (0.7 + r() * 0.12)); return [c, s, p, p * unit, Math.round(2 + r() * 9)] }),
      byFundraiser: FUNDRAISERS.filter((x) => f.fundraiser === 'all' || f.fundraiser === x).map((x) => { const s = Math.round(subs * 0.06 * (0.5 + r())); const p = Math.round(s * 0.7); return [x, Math.round(s * 7.5), s, p, p * unit] }),
    }
  }

  const bars = (rows, cur, fmt) => { const max = Math.max(...rows.map((x) => x[1]), 1); return `<div class="space-y-2.5">${rows.map(([l, v]) => `<div class="space-y-1"><div class="flex justify-between gap-3 text-sm"><span>${l}</span><span class="tabular-nums text-muted-foreground">${fmt ? fmt(v) : v.toLocaleString('id-ID')}</span></div><div class="h-2 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full bg-primary" style="width:${v / max * 100}%"></div></div></div>`).join('')}</div>` }
  const card = (title, sub, inner, extra = '') => `<div class="card gap-3 py-5 ${extra}"><div class="px-5"><h3 class="font-semibold">${title}</h3>${sub ? `<p class="text-sm text-muted-foreground">${sub}</p>` : ''}</div><div class="px-5">${inner}</div></div>`
  const table = (head, rows, right) => `<div class="overflow-x-auto rounded-md border"><table class="tbl"><thead><tr>${head.map((h, i) => `<th class="${i === 0 ? 'pl-3' : ''} ${right.includes(i) ? 'text-right' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i === 0 ? 'pl-3 font-medium' : ''} ${right.includes(i) ? 'text-right tabular-nums' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`

  /** Renders the report into `el`. `scope.campaign` fixes the campaign (workspace); `scope.role` 'cs' limits to own donations. */
  function mount(el, scope = {}) {
    const fixed = scope.campaign
    const cur0 = fixed ? CAMPAIGNS.find((c) => c[0] === fixed)[1] : 'IDR'
    const f = { period: '30', campaign: fixed || 'all', cs: 'all', fundraiser: 'all', status: 'all', cur: cur0 }
    const draw = () => {
      const d = data(f), cur = f.cur, m = (n) => money(n, cur)
      const avg = d.paidCount ? Math.round(d.principal / d.paidCount) : 0
      const periodLabel = PERIODS.find((p) => p[0] === f.period)[1]
      el.innerHTML = `
        <div class="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap [&_select]:w-full sm:[&_select]:w-auto">
          ${sel('period', 'Periode', PERIODS.map(([v, l]) => [v, l]), f.period)}
          ${fixed ? '' : sel('campaign', 'Kampanye', [['all', 'Semua kampanye'], ...CAMPAIGNS.filter((c) => c[1] === cur).map(([n]) => [n, n])], f.campaign)}
          ${scope.role === 'cs' ? '' : sel('cs', 'CS', [['all', 'Semua CS'], ...CS.map((c) => [c, c])], f.cs)}
          ${sel('fundraiser', 'Penggalang', [['all', 'Semua penggalang'], ...FUNDRAISERS.map((x) => [x, x])], f.fundraiser)}
          ${sel('status', 'Status', [['all', 'Semua status'], ['paid', 'Lunas saja']], f.status)}
          ${fixed ? '' : `<div class="tabs-list" role="tablist" aria-label="Mata uang">${['IDR', 'MYR'].map((c) => `<button type="button" class="tabs-trigger" data-cur="${c}" aria-selected="${cur === c}">${c}</button>`).join('')}</div>`}
          <button type="button" class="btn btn-outline col-span-2 sm:ml-auto" data-export><i data-lucide="download"></i>Ekspor XLSX</button>
        </div>
        ${scope.role === 'cs' ? '<p class="proto-note">Tampilan CS: hanya donasi yang ditugaskan kepada Anda.</p>' : ''}
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 min-[1700px]:grid-cols-5">
          <div class="stat"><div class="text-sm text-muted-foreground">Terkumpul (lunas)</div><div class="text-2xl font-semibold tabular-nums">${m(d.principal)}</div><div class="text-xs text-muted-foreground">Pokok donasi, tanpa kode unik${d.unique ? ` (${m(d.unique)})` : ''}</div></div>
          <div class="stat"><div class="text-sm text-muted-foreground">Donasi lunas</div><div class="text-2xl font-semibold tabular-nums">${d.paidCount.toLocaleString('id-ID')}</div><div class="text-xs text-muted-foreground">dari ${d.subs.toLocaleString('id-ID')} pengajuan</div></div>
          <div class="stat"><div class="text-sm text-muted-foreground">Menunggu</div><div class="text-2xl font-semibold tabular-nums">${d.waiting.toLocaleString('id-ID')}</div><div class="text-xs text-muted-foreground">${m(d.waitingAmount)} belum masuk</div></div>
          <div class="stat"><div class="text-sm text-muted-foreground">Closing rate</div><div class="text-2xl font-semibold tabular-nums">${pct(d.paidCount, d.subs)}</div><div class="text-xs text-muted-foreground">Lunas ÷ semua pengajuan (tanpa sampah)</div></div>
          <div class="stat"><div class="text-sm text-muted-foreground">Rata-rata donasi</div><div class="text-2xl font-semibold tabular-nums">${m(avg)}</div><div class="text-xs text-muted-foreground">Pokok lunas ÷ jumlah lunas</div></div>
        </div>
        ${card('Donasi lunas per hari', `${periodLabel} · ${cur}`, `<div class="flex h-44 items-end gap-1">${d.days.map((v, i) => `<div class="flex-1 rounded-t bg-primary/80 hover:bg-primary" style="height:${Math.max(3, v / Math.max(...d.days) * 100)}%" title="Hari ${i + 1}: ${m(v)}"></div>`).join('')}</div>
          <div class="mt-2 flex justify-between text-xs text-muted-foreground"><span>${d.days.length} hari lalu</span><span>Hari ini</span></div>`)}
        <div class="grid grid-cols-1 gap-6 xl:grid-cols-3">
          ${card('Waktu sampai lunas', 'Dari pengajuan sampai uang diterima', bars(d.ttp, cur, (v) => v + '%'))}
          ${card('Metode pembayaran', 'Jumlah donasi lunas', bars(d.methods, cur))}
          ${card('Perangkat', 'Berdasarkan pengajuan, bukan kunjungan', bars(d.devices, cur))}
        </div>
        ${card('Sumber (UTM)', 'Pengajuan yang membawa UTM. Kunjungan tanpa pengajuan tidak dihitung di sini.', table(['Source', 'Medium', 'Campaign', 'Pengajuan', 'Lunas', 'Closing', 'Terkumpul'], d.utm.map(([s, md, c, n, p, a]) => [s, md, c, n.toLocaleString('id-ID'), p.toLocaleString('id-ID'), pct(p, n), m(a)]), [3, 4, 5, 6]))}
        <div class="grid grid-cols-1 gap-6 ${fixed || scope.role === 'cs' ? '' : '2xl:grid-cols-2'}">
          ${fixed ? '' : card('Per kampanye', '', table(['Kampanye', 'Pengajuan', 'Lunas', 'Closing', 'Terkumpul'], d.byCampaign.map(([n, s, p, a]) => [n, s.toLocaleString('id-ID'), p.toLocaleString('id-ID'), pct(p, s), m(a)]), [1, 2, 3, 4]))}
          ${scope.role === 'cs' ? '' : card('Per CS', 'Rata-rata jam sampai lunas untuk donasi yang ditangani', table(['CS', 'Pengajuan', 'Lunas', 'Closing', 'Terkumpul', 'Jam ke lunas'], d.byCs.map(([n, s, p, a, h]) => [n, s.toLocaleString('id-ID'), p.toLocaleString('id-ID'), pct(p, s), m(a), h + ' jam']), [1, 2, 3, 4, 5]))}
        </div>
        ${card('Per penggalang', 'Kunjungan dari tautan referral, lalu pengajuan dan lunas', table(['Penggalang', 'Kunjungan', 'Pengajuan', 'Lunas', 'Terkumpul'], d.byFundraiser.map(([n, v, s, p, a]) => [n, v.toLocaleString('id-ID'), s.toLocaleString('id-ID'), p.toLocaleString('id-ID'), m(a)]), [1, 2, 3, 4]))}
        <p class="text-xs text-muted-foreground">IDR dan MYR tidak pernah dijumlahkan. Donasi di tempat sampah tidak dihitung. Angka berasal dari donasi tercatat, termasuk hasil impor.</p>`
      P.icons()
    }
    el.addEventListener('change', (e) => { const k = e.target.dataset.f; if (k) { f[k] = e.target.value; draw() } })
    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-cur]'); if (c) { f.cur = c.dataset.cur; f.campaign = 'all'; draw() }
      if (e.target.closest('[data-export]')) {
        const parts = [PERIODS.find((p) => p[0] === f.period)[1], f.campaign === 'all' ? 'semua kampanye' : f.campaign, f.cs === 'all' ? null : f.cs, f.fundraiser === 'all' ? null : f.fundraiser, f.status === 'paid' ? 'lunas saja' : null, f.cur].filter(Boolean)
        const dlg = document.getElementById('dlg-export')
        if (dlg) { dlg.querySelector('[data-export-scope]').textContent = parts.join(' · '); P.open('dlg-export') } else P.toast('Ekspor disiapkan sebagai tugas.')
      }
    })
    draw()
  }

  /** The export dialog both pages share: filters are summarised, the file is made by a background job. */
  const exportDialog = `<div id="dlg-export" data-overlay class="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4" hidden>
    <div class="grid w-full max-w-lg gap-4 rounded-lg border bg-background p-6 shadow-lg">
      <div class="space-y-2"><h2 class="text-lg font-semibold">Ekspor donasi ke XLSX</h2><p class="text-sm text-muted-foreground">Mengikuti filter yang sedang dipakai:</p><p class="rounded-md bg-muted px-3 py-2 text-sm" data-export-scope></p></div>
      <fieldset class="space-y-2"><legend class="label mb-2">Kolom</legend>
        <label class="flex items-start gap-2 text-sm"><input type="radio" name="exp-cols" checked class="mt-0.5 size-4 accent-primary"><span>Lengkap (30 kolom)<span class="block text-xs text-muted-foreground">Cakupan ekspor DonasiAja, ditambah kolom pokok, kode unik, total, dan mata uang terpisah.</span></span></label>
        <label class="flex items-start gap-2 text-sm"><input type="radio" name="exp-cols" class="mt-0.5 size-4 accent-primary"><span>Ringkas<span class="block text-xs text-muted-foreground">Invoice, tanggal, nama, kampanye, total, status, CS.</span></span></label>
      </fieldset>
      <p class="text-xs text-muted-foreground">Berkas dibuat di latar belakang dan disimpan privat. Unduh dari Impor &amp; ekspor; tautannya kedaluwarsa setelah 7 hari. Isian yang diawali =, +, − atau @ ditulis sebagai teks, bukan rumus.</p>
      <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button class="btn btn-outline" data-close>Batal</button><button class="btn btn-primary" data-close onclick="P.toast('Ekspor sedang dibuat. Tautan unduh muncul di Impor & ekspor.')">Buat ekspor</button></div>
    </div></div>`

  return { mount, exportDialog, CAMPAIGNS }
})()
