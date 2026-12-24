// Sheets and dialogs about a student's money and leave (SPEC §6.4–§6.13), shared by Tagihan, Kartu siswa, Transfer and Siswa.
// Every action writes through window.S, whose rules throw the message to show, then calls the page's render().
(() => {
const db = S.db, $ = (id) => document.getElementById(id), sum = (list, f) => list.reduce((a, x) => a + f(x), 0), central = () => S.role === 'pusat'
const texts = (v) => S.linesOf(v.id).map((l) => UI.esc(l.text)), line = (id) => db.lines.find((l) => l.id === id)
const kv = (a, b, cls = '') => `<div class="kv ${cls}"><span>${a}</span><span class="tabular-nums">${b}</span></div>`
const check = (id, label, hint = '', on = false, change = '') => `<label class="flex items-start gap-2 text-sm"><input id="${id}" type="checkbox" class="mt-0.5 size-4 accent-[var(--primary)]" ${on ? 'checked' : ''} ${change ? `onchange="${change}"` : ''}><span>${label}${hint ? `<span class="block text-xs text-muted-foreground">${hint}</span>` : ''}</span></label>`
const icon = (name, cls = 'size-4') => `<i data-lucide="${name}" class="${cls}"></i>`
const warn = (html) => `<div class="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">${icon('triangle-alert', 'mt-0.5 size-4 shrink-0 text-warning')}<span class="min-w-0">${html}</span></div>`

document.addEventListener('DOMContentLoaded', () => document.body.insertAdjacentHTML('beforeend',
  UI.sheet('pay', '<span id="payTitle"></span>', '<div id="payBody" class="space-y-4"></div>', `<button class="btn btn-outline" data-close>Batal</button><button class="btn btn-primary" onclick="B.doPay()">Simpan pembayaran</button>`)
  + UI.sheet('detail', 'Rincian tagihan', '<div id="detailBody" class="space-y-4"></div>')
  + UI.dialog('ask', '<span id="askTitle"></span>', '<div id="askBody" class="max-h-[60vh] space-y-4 overflow-auto p-1"></div><p id="askErr" class="text-sm text-destructive" hidden></p>', `<button class="btn btn-outline" data-close>Tutup</button><button id="askGo" class="btn" onclick="B.go()"></button>`)))

/** One dialog for every small form. `run` throws the message to show; `after` runs when it did not. */
let asking = null
function ask({ title, body, label, danger, run, after, toast }) {
  asking = { run, after, toast }
  $('askTitle').textContent = title; $('askBody').innerHTML = body; $('askErr').hidden = true
  $('askGo').textContent = label || ''; $('askGo').hidden = !label; $('askGo').className = `btn ${danger ? 'btn-destructive' : 'btn-primary'}`
  P.open('ask')
}
function refresh() { window.render?.(); P.icons(); if (!$('detail').hidden && B.shown) B.openDetail(B.shown) }
const reasonField = (hint = '') => UI.field('Alasan *', '<input id="askReason" class="input">', hint)
const reason = () => { const v = $('askReason').value.trim(); if (!v) throw new Error('Alasan wajib diisi.'); return v }

window.B = {
  shown: null, texts, warn, kv,
  go() {
    try { const out = asking.run(); if (out === false) return; P.close('ask'); refresh(); if (asking.toast) P.toast(typeof asking.toast === 'function' ? asking.toast(out) : asking.toast); asking.after?.(out) }
    catch (e) { $('askErr').textContent = e.message; $('askErr').hidden = false }
  },
  dueText: (v) => `<span class="${S.isOverdue(v) ? 'font-medium text-destructive' : ''}">${UI.date(v.dueOn)}</span>${S.isOverdue(v) ? `<span class="block text-xs text-destructive">lewat ${S.daysLate(v)} hari</span>` : ''}`,
  stateBadge: (v) => UI.billBadge(S.state(v)) + (v.owed && S.waitingFor(v.id) ? ' <span class="badge badge-warning">Transfer menunggu</span>' : ''),
  /** With codes on, sending a bill first makes a transfer request; else it is the plain reminder of phase A. */
  sendButton: (s, invoices, cls, label) => S.codesOn()
    ? `<button class="${cls}" onclick="B.openSend(${s.id},[${invoices.map((v) => v.id)}])" title="Kirim tagihan" aria-label="Kirim tagihan">${icon('send')}${label ? 'Kirim tagihan' : ''}</button>`
    : `<a class="${cls}" target="_blank" href="${S.waReminder(invoices)}" title="Ingatkan lewat WhatsApp" aria-label="Ingatkan lewat WhatsApp">${icon('message-circle')}${label ? 'Ingatkan' : ''}</a>`,

  reasonDialog: ({ title, label, text, toast, run }) => ask({ title, label, danger: true, toast, body: `<p class="text-sm text-muted-foreground">${text}</p>${reasonField()}`, run: () => { run(reason()) } }),

  // ---- pay: one payment, one receipt; money left over goes to the balance (SPEC §6.6, §6.11)
  openPay(studentId, invoiceId, deposit = false) {
    const s = B.payFor = S.student(studentId), open = S.openInvoices(studentId), balance = S.balanceOf(studentId), waiting = [...new Set(open.map((v) => S.waitingFor(v.id)).filter(Boolean))]
    B.receivedTouched = false; $('payTitle').textContent = deposit ? 'Setor saldo' : 'Catat pembayaran'
    $('payBody').innerHTML = `<div class="flex items-start justify-between gap-3"><div><div class="font-medium">${UI.esc(s.name)}</div><div class="text-sm text-muted-foreground">${S.gradeLabel(s.grade)} · ${S.branchName(s.branchId)}</div></div><div class="text-right text-sm"><span class="text-muted-foreground">Saldo</span><div class="font-medium tabular-nums">${P.rp(balance)}</div></div></div>
      ${waiting.map((p) => warn(`Transfer ${P.rp(p.amount)} dari ${UI.esc(p.payer)} masih menunggu verifikasi. <a class="font-medium underline" href="app-transfer.html">Periksa dulu</a> supaya tidak tercatat dua kali.`)).join('')}
      ${balance && open.length && !deposit ? `<div class="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"><span>Ada saldo yang bisa dipakai.</span><button class="btn btn-outline btn-sm" onclick="P.close('pay');B.openUse(${s.id})">Pakai saldo</button></div>` : ''}
      ${open.length ? `<ul class="divide-y rounded-lg border">${open.map((v) => `<li class="space-y-2 p-3" data-row="${v.id}"><label class="flex items-start gap-3 text-sm"><input type="checkbox" class="mt-0.5 size-4 accent-[var(--primary)]" ${!deposit && (!invoiceId || v.id === invoiceId) ? 'checked' : ''} onchange="B.payTotal()">
          <span class="min-w-0 flex-1">${texts(v).join('<br>')}<span class="block text-xs text-muted-foreground">jatuh tempo ${UI.date(v.dueOn)}</span></span><span class="text-right tabular-nums">${P.rp(v.owed)}${v.owed < v.total ? `<span class="block text-xs text-muted-foreground">sisa dari ${P.rp(v.total)}</span>` : ''}</span></label>
          <div class="flex items-center gap-2 pl-7"><span class="text-xs text-muted-foreground">Dibayar</span><input class="input h-8 w-32 text-right tabular-nums" aria-label="Nominal dibayar" inputmode="numeric" value="${v.owed.toLocaleString('id-ID')}" oninput="B.payTotal()"><span class="text-xs" data-note></span></div></li>`).join('')}
        <li class="flex justify-between p-3 text-sm font-medium"><span>Untuk tagihan</span><span id="payTotal" class="tabular-nums"></span></li></ul>` : '<p class="text-sm text-muted-foreground">Tidak ada tagihan terbuka. Uangnya disimpan sebagai saldo.</p>'}
      <div class="space-y-3 rounded-lg border p-4">${UI.field('Uang diterima', '<input id="received" class="input text-right tabular-nums" inputmode="numeric" oninput="B.receivedTouched=true;B.payTotal()">')}
        <div id="excessRow">${check('toBalance', 'Simpan kelebihan ke saldo', '', deposit || !open.length)}<p id="excess" class="pl-6 text-xs text-muted-foreground"></p></div></div>
      ${UI.field('Nama pembayar', `<input id="payer" class="input" value="${UI.esc(s.parentName)}">`)}
      <div class="grid grid-cols-2 gap-3">${UI.field('Tanggal bayar', `<input id="paidOn" type="date" class="input" value="${S.TODAY}">`)}${UI.field('Metode', `<select id="method" class="input" onchange="B.payTotal()"><option value="tunai">Tunai</option><option value="transfer">Transfer</option></select>`)}</div>
      <p id="payHow" class="text-xs text-muted-foreground"></p><p id="payErr" class="text-sm text-destructive" hidden></p>`
    document.querySelector('#pay [data-foot]').hidden = false; B.payTotal(); P.open('pay')
  },
  payRows: () => [...document.querySelectorAll('#payBody [data-row]')].map((el) => ({ el, inv: db.invoices.find((v) => v.id === +el.dataset.row), on: el.querySelector('input[type=checkbox]').checked, amount: P.digits(el.querySelector('input.input').value) })),
  payTotal() {
    const rows = B.payRows(); $('payErr').hidden = true
    rows.forEach(({ el, inv, on, amount }) => {
      const note = el.querySelector('[data-note]'), bad = amount > inv.owed || amount < 1
      el.querySelector('input.input').disabled = !on
      note.textContent = !on ? '' : amount > inv.owed ? 'melebihi sisa' : amount < 1 ? 'isi nominal' : amount < inv.owed ? `sisa ${P.rp(inv.owed - amount)}` : 'lunas'
      note.className = 'text-xs ' + (bad ? 'text-destructive' : amount < inv.owed ? 'text-warning' : 'text-success')
    })
    const total = sum(rows.filter((r) => r.on), (r) => r.amount)
    if ($('payTotal')) $('payTotal').textContent = P.rp(total)
    if (!B.receivedTouched) $('received').value = total ? total.toLocaleString('id-ID') : ''
    const over = P.digits($('received').value) - total
    $('excessRow').hidden = over <= 0; $('excess').textContent = over > 0 ? `${P.rp(over)} masuk saldo ${B.payFor.name} dan dipakai untuk tagihan berikutnya.` : ''
    $('payHow').textContent = $('method').value === 'transfer' && db.settings.verifyTransfers ? 'Transfer menunggu verifikasi dulu. Kwitansi terbit, tagihan lunas, dan kas tercatat setelah diverifikasi.' : 'Semua yang dicentang masuk satu kwitansi. Isi nominal lebih kecil untuk membayar sebagian.'
  },
  doPay() {
    let p; const s = B.payFor
    try { p = S.pay(s.id, { payer: $('payer').value.trim() || s.parentName, paidOn: $('paidOn').value, method: $('method').value, received: P.digits($('received').value), toBalance: $('toBalance').checked, items: B.payRows().filter((r) => r.on).map((r) => ({ invoiceId: r.inv.id, amount: r.amount })) }) }
    catch (e) { $('payErr').textContent = e.message; $('payErr').hidden = false; $('payErr').scrollIntoView({ block: 'nearest' }); return }
    S.log(p.number ? 'Pembayaran dicatat' : 'Transfer dicatat', `${s.name}: ${p.number || 'menunggu verifikasi'} ${P.rp(p.amount)}`, s.branchId)
    $('payBody').innerHTML = B.paid(p); document.querySelector('#pay [data-foot]').hidden = true; refresh()
  },
  /** What the staff sees right after recording: the receipt, or that the transfer waits. */
  paid: (p) => p.number ? `<div class="space-y-3 rounded-lg border border-success/40 bg-success/10 p-4 text-sm"><div class="flex items-center gap-2 font-medium text-success">${icon('circle-check')}Pembayaran diterima</div>
      <div class="kv"><span>Kwitansi</span><a class="font-mono text-primary" href="kwitansi.html?id=${p.id}">${p.number}</a></div>${B.receiptLines(p)}${kv('Diterima', P.rp(p.amount), 'border-t pt-2 font-medium')}
      <div class="flex flex-wrap gap-2"><a class="btn btn-primary btn-sm" target="_blank" href="${S.waReceipt(p)}" onclick="B.markSent(${p.id})">${icon('send')}Kirim kwitansi</a><a class="btn btn-outline btn-sm" href="kwitansi.html?id=${p.id}">${icon('printer')}Cetak</a></div></div>`
    : `<div class="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm"><div class="flex items-center gap-2 font-medium text-warning">${icon('hourglass')}Menunggu verifikasi</div><p>Transfer ${P.rp(p.amount)} dicatat. Belum ada kwitansi dan tagihannya masih terbuka sampai uangnya terlihat di rekening.</p><a class="btn btn-outline btn-sm" href="app-transfer.html">Buka Transfer</a></div>`,
  receiptLines: (p) => S.allocationsOf(p.id).map((a) => kv(`${UI.esc(line(a.lineId).text)}${a.after ? `<span class="block text-xs">sisa ${P.rp(a.after)}</span>` : ''}`, P.rp(a.amount))).concat(S.extrasOf(p).map((x) => kv(x.text, P.rp(x.amount)))).join(''),
  markSent(id) { db.payments.find((p) => p.id === id).sentAt ||= S.TODAY; S.save() },

  // ---- balance (SPEC §6.11)
  openUse(studentId) {
    const s = S.student(studentId), open = S.openInvoices(studentId); let left = S.balanceOf(studentId)
    ask({ title: 'Pakai saldo', label: 'Pakai saldo', toast: 'Saldo dipakai. Tidak ada entri kas baru, karena uangnya sudah tercatat saat diterima.',
      body: `<p class="text-sm">${UI.esc(s.name)} punya saldo <b>${P.rp(left)}</b>.</p><ul class="divide-y rounded-lg border">${open.map((v) => { const n = Math.min(left, v.owed); left -= n; return `<li class="flex items-center gap-3 p-3 text-sm" data-use="${v.id}"><span class="min-w-0 flex-1">${texts(v).join('<br>')}<span class="block text-xs text-muted-foreground">sisa ${P.rp(v.owed)}, jatuh tempo ${UI.date(v.dueOn)}</span></span><input class="input h-8 w-28 text-right tabular-nums" inputmode="numeric" aria-label="Saldo dipakai" value="${n.toLocaleString('id-ID')}"></li>` }).join('')}</ul>`,
      run() { const items = [...document.querySelectorAll('[data-use]')].map((el) => ({ invoiceId: +el.dataset.use, amount: P.digits(el.querySelector('input').value) })).filter((x) => x.amount); S.useBalance(studentId, items); S.log('Saldo dipakai', `${s.name}: ${P.rp(sum(items, (i) => i.amount))}`, s.branchId) } })
  },
  undoUse(rowId) {
    const row = db.balance.find((b) => b.id === rowId), s = S.student(row.studentId)
    ask({ title: 'Batalkan pemakaian saldo', danger: true, label: 'Batalkan pemakaian', toast: 'Pemakaian dibatalkan; saldonya kembali.', body: `<p class="text-sm text-muted-foreground">${P.rp(-row.delta)} kembali ke saldo ${UI.esc(s.name)} dan tagihan ${row.note} terbuka lagi.</p>${reasonField()}`,
      run() { const r = reason(); S.undoUse(rowId, r); S.log('Pemakaian saldo dibatalkan', `${s.name}, ${P.rp(-row.delta)}: ${r}`, s.branchId) } })
  },
  openRefund(studentId) {
    const s = S.student(studentId), max = S.balanceOf(studentId)
    ask({ title: 'Kembalikan saldo', label: 'Kembalikan', toast: 'Uang dikembalikan dan tercatat sebagai kas keluar.', body: `<p class="text-sm">Saldo ${UI.esc(s.name)}: <b>${P.rp(max)}</b></p><div class="grid grid-cols-2 gap-3">${UI.field('Nominal *', `<input id="rfAmount" class="input" inputmode="numeric" value="${max.toLocaleString('id-ID')}">`)}${UI.field('Tanggal', `<input id="rfOn" type="date" class="input" value="${S.TODAY}">`)}</div>${UI.field('Keterangan', '<input id="rfNote" class="input" placeholder="Tunai ke Ibu…">')}<p class="text-xs text-muted-foreground">Masuk buku kas cabang sebagai kas keluar, kategori Pengembalian.</p>`,
      run() { const n = P.digits($('rfAmount').value); S.refund(studentId, n, $('rfOn').value, $('rfNote').value.trim()); S.log('Saldo dikembalikan', `${s.name}: ${P.rp(n)}`, s.branchId) } })
  },
  voidRefund(rowId) {
    const row = db.balance.find((b) => b.id === rowId), s = S.student(row.studentId)
    ask({ title: 'Batalkan pengembalian', danger: true, label: 'Batalkan pengembalian', toast: 'Pengembalian dibatalkan.', body: `<p class="text-sm text-muted-foreground">${P.rp(-row.delta)} kembali ke saldo ${UI.esc(s.name)} dan entri kas keluarnya dicoret.</p>${reasonField()}`,
      run() { const r = reason(); S.voidRefund(rowId, r); S.log('Pengembalian dibatalkan', `${s.name}, ${P.rp(-row.delta)}: ${r}`, s.branchId) } })
  },

  // ---- session packages (SPEC §6.15): the next package pays the owed sessions first, then the pay sheet opens
  openRefill(enrollmentId) {
    const e = db.enrollments.find((x) => x.id === enrollmentId), s = S.student(e.studentId)
    let r; try { r = S.refillPreview(enrollmentId) } catch (x) { const v = S.pack(enrollmentId).unpaid; P.toast(x.message, 'error'); if (v) B.openPay(s.id, v.id); return }
    ask({ title: 'Isi ulang paket', label: 'Buat tagihan paket', body: `<p class="text-sm">${UI.esc(s.name)}, ${UI.esc(S.program(e.programId).name)}</p><div class="rounded-lg border p-4 text-sm">${kv(UI.esc(r.fee.name), P.rp(r.amount), 'font-medium')}${r.debt ? kv('Hutang sekarang', `${r.debt} sesi`) : kv('Sisa sekarang', `${r.left} sesi`)}</div>
        <div class="space-y-1 rounded-lg bg-muted/60 p-4 text-sm"><div class="text-xs text-muted-foreground">Setelah dibayar</div>${r.pays ? kv('Melunasi hutang, dari yang paling lama', `${r.pays} sesi`) : ''}${r.still ? kv('Masih hutang', `${r.still} sesi`, 'font-medium text-destructive') : kv('Sisa', `${r.after} sesi`, 'font-medium')}</div>
        <p class="text-xs text-muted-foreground">${r.still ? 'Hutangnya lebih besar dari isi paket. Sisanya dilunasi paket berikutnya. ' : ''}Sesi baru dihitung setelah tagihannya lunas${r.fee.params.expiresDays ? `, dan berlaku ${r.fee.params.expiresDays} hari sejak itu` : ''}.</p>`,
      run() { const v = S.refill(enrollmentId); S.log('Paket diisi ulang', `${s.name}: ${v.number}`, s.branchId); return v }, toast: (v) => v.owed ? 'Tagihan paket terbit. Lanjutkan dengan pembayarannya.' : 'Paket langsung dibayar dari saldo.', after: (v) => { if (v.owed) B.openPay(s.id, v.id) } })
  },
  /** The choice for owed sessions of a program that ends (proposed, SPEC §11 question 16); also used by `Akhiri program`. */
  debtChoice(enrollmentId, later) {
    const p = S.pack(enrollmentId); if (!p?.debt) return ''
    if (p.unpaid) return warn(`Masih hutang ${p.debt} sesi, dan paket ${p.unpaid.number} belum dibayar. Paket itu melunasi hutangnya bila dibayar. Kalau tidak jadi, batalkan dulu tagihannya.`)
    const each = S.sessionPrice(p.fee), pick = (v, label, hint, on) => `<label class="flex items-start gap-2 text-sm"><input type="radio" name="debt" value="${v}" class="mt-1 accent-[var(--primary)]" ${on ? 'checked' : ''} onchange="document.getElementById('debtWhy').hidden=this.value!=='hapus'"><span>${label}<span class="block text-xs text-muted-foreground">${hint}</span></span></label>`
    return `<div class="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4"><div class="text-sm font-medium">Masih hutang ${p.debt} sesi, sejak ${UI.date(p.oldest)}</div>
      ${pick('tagih', `Tagih ${p.debt} sesi, ${P.rp(p.debt * each)}`, `${P.rp(each)} per sesi: harga paket dibagi ${p.fee.params.sessions}.`, true)}${pick('hapus', 'Hapus hutangnya', 'Tidak ditagih. Alasannya masuk audit log.')}${later ? pick('nanti', 'Putuskan nanti', 'Hutangnya tetap terlihat di Kartu siswa dan laporan Sisa sesi.') : ''}
      <div id="debtWhy" hidden>${UI.field('Alasan *', '<input id="debtReason" class="input">')}</div></div>`
  },
  readDebt: () => { const how = document.querySelector('[name=debt]:checked')?.value; if (!how) return null; const why = $('debtReason').value.trim(); if (how === 'hapus' && !why) throw new Error('Alasan wajib diisi.'); return { how, reason: why } },
  openDebt(enrollmentId) {
    const e = db.enrollments.find((x) => x.id === enrollmentId), s = S.student(e.studentId), unpaid = S.pack(enrollmentId).unpaid
    ask({ title: 'Selesaikan hutang sesi', label: unpaid ? '' : 'Simpan', body: `<p class="text-sm">${UI.esc(s.name)}, ${UI.esc(S.program(e.programId).name)}</p>${B.debtChoice(enrollmentId)}`, run() { const d = B.readDebt(); return S.settleDebt(enrollmentId, d.how, d.reason) }, toast: (v) => v.owed ? 'Hutang sesi ditagih.' : 'Hutang sesi selesai.' })
  },

  // ---- credit note: always on one line (SPEC §6.11)
  openNote(lineId) {
    const l = line(lineId), v = db.invoices.find((x) => x.id === l.invoiceId), s = S.student(v.studentId), max = l.amount - S.creditedOn(lineId)
    B.noteLine = l
    const start = l.plan === 'credit' ? Math.min(max, S.unusedOn(l) * Math.floor(l.amount / l.sessions)) : max // a package: the value of what was not used
    ask({ title: 'Nota kredit', label: 'Buat nota kredit', toast: (n) => n.toBalance ? `Nota kredit dibuat. ${P.rp(n.toBalance)} masuk saldo.` : 'Nota kredit dibuat. Sisa tagihan berkurang.',
      body: `<div class="rounded-lg border p-3 text-sm"><div class="font-medium">${UI.esc(l.text)}</div><div class="text-xs text-muted-foreground">${UI.esc(s.name)} · ${v.number}</div>${kv('Nilai baris', P.rp(max))}${kv('Sudah dibayar', P.rp(S.paidOnLine(lineId)))}${kv('Sisa', P.rp(S.openOn(l)))}</div>
        ${UI.field('Dikurangi sebesar *', `<input id="cnAmount" class="input" inputmode="numeric" value="${start.toLocaleString('id-ID')}" oninput="B.drawNote()">`)}${l.plan === 'credit' ? UI.field('Sesi yang dibatalkan', `<input id="cnSessions" class="input" inputmode="numeric" value="${S.unusedOn(l)}">`, `Paling banyak ${S.unusedOn(l)} sesi yang belum dipakai.`) : ''}<div id="cnOut" class="rounded-lg bg-muted/60 p-3 text-sm"></div>${reasonField('Kwitansi yang sudah terbit tidak berubah.')}`,
      run() { const r = reason(), n = P.digits($('cnAmount').value), out = S.creditNote(lineId, n, r, P.digits($('cnSessions')?.value || '')); S.log('Nota kredit dibuat', `${s.name}, ${v.number}: ${P.rp(n)}, ${r}`, s.branchId); return out } })
    B.drawNote()
  },
  drawNote() {
    const n = P.digits($('cnAmount').value), open = S.openOn(B.noteLine), cut = Math.min(n, open)
    $('cnOut').innerHTML = n > B.noteLine.amount - S.creditedOn(B.noteLine.id) ? '<span class="text-destructive">Nominal melebihi nilai tagihan ini.</span>' : kv('Mengurangi sisa tagihan', P.rp(cut)) + kv('Masuk saldo siswa (sudah dibayar)', P.rp(n - cut))
  },
  voidNote(id) {
    const n = db.notes.find((x) => x.id === id), s = S.student(n.studentId)
    ask({ title: 'Batalkan nota kredit', danger: true, label: 'Batalkan nota kredit', toast: 'Nota kredit dibatalkan.', body: `<p class="text-sm text-muted-foreground">Tagihan kembali seperti sebelum dikurangi ${P.rp(n.amount)}.${n.toBalance ? ` ${P.rp(n.toBalance)} diambil lagi dari saldo.` : ''}</p>${reasonField()}`,
      run() { const r = reason(); S.voidNote(id, r); S.log('Nota kredit dibatalkan', `${s.name}, ${P.rp(n.amount)}: ${r}`, s.branchId) } })
  },

  // ---- sending a bill with a unique code (SPEC §6.12)
  openSend(studentId, ids) {
    const s = S.student(studentId), open = S.openInvoices(studentId)
    ask({ title: 'Kirim tagihan', label: 'Buat pesan', body: `<p class="text-sm">${UI.esc(s.name)}, wali ${UI.esc(s.parentName)}</p><ul class="divide-y rounded-lg border">${open.map((v) => `<li><label class="flex items-start gap-3 p-3 text-sm"><input type="checkbox" class="send-pick mt-0.5 size-4 accent-[var(--primary)]" value="${v.id}" ${!ids || ids.includes(v.id) ? 'checked' : ''}><span class="min-w-0 flex-1">${texts(v).join('<br>')}<span class="block text-xs text-muted-foreground">jatuh tempo ${UI.date(v.dueOn)}${S.waitingFor(v.id) ? ' · transfer menunggu verifikasi' : ''}</span></span><span class="tabular-nums">${P.rp(v.owed)}</span></label></li>`).join('')}</ul>
        <p class="text-xs text-muted-foreground">Orang tua diminta mentransfer nominal yang tepat dengan kode unik, supaya transfernya mudah dikenali di mutasi rekening.</p>`,
      run() {
        const picked = [...document.querySelectorAll('.send-pick:checked')].map((x) => +x.value), q = S.sendBill(studentId, picked)
        if (!q.reused) S.log('Tagihan dikirim', `${s.name}: ${P.rp(q.payable)}${q.code ? `, kode ${q.code}` : ', tanpa kode'}`, s.branchId)
        $('askGo').hidden = true; $('askErr').hidden = true
        $('askBody').innerHTML = `<div class="rounded-lg border p-4 text-sm">${kv('Tagihan', P.rp(q.amount))}${q.code ? kv('Kode unik', `+${q.code}`) : ''}<div class="mt-2 border-t pt-2"><div class="text-xs text-muted-foreground">Nominal yang harus ditransfer</div><div class="text-2xl font-semibold tabular-nums">${P.rp(q.payable)}</div></div></div>
          ${q.code ? `<p class="text-sm text-muted-foreground">${q.reused ? 'Tagihan ini sudah pernah dikirim; kodenya tetap sama.' : 'Kode baru dibuat.'} Berlaku sampai ${UI.date(q.expiresOn)}.</p>` : warn('Kode unik habis. Cocokkan transfer ini secara manual.')}
          <details class="text-sm"><summary class="cursor-pointer text-muted-foreground">Lihat isi pesan</summary><pre class="mt-2 rounded-lg bg-muted/60 p-3 font-sans text-xs whitespace-pre-wrap">${UI.esc(decodeURIComponent(S.waReminder(picked.map((id) => db.invoices.find((v) => v.id === id)), q).split('text=')[1]))}</pre></details>
          <a class="btn btn-primary w-full" target="_blank" href="${S.waReminder(picked.map((id) => db.invoices.find((v) => v.id === id)), q)}">${icon('send')}Kirim lewat WhatsApp</a>`
        refresh(); return false
      } })
  },

  // ---- leave (SPEC §6.10): the whole student, or one program
  openLeave(studentId, enrollmentId) {
    const s = S.student(studentId), all = S.enrollmentsOf(studentId).filter((e) => e.status === 'aktif' && (!enrollmentId || e.id === enrollmentId)); B.leaveIds = all.map((e) => e.id)
    ask({ title: enrollmentId ? `Cuti dari ${S.program(all[0].programId).name}` : `${s.name} cuti`, label: enrollmentId ? 'Cutikan program ini' : 'Jadikan cuti', toast: enrollmentId ? 'Program dicutikan. Program lain tetap berjalan.' : `${s.name} cuti.`,
      body: `<p class="text-sm">${enrollmentId ? 'Hanya program ini yang berhenti ditagih. Siswa tetap aktif.' : `Semua program (${all.map((e) => S.program(e.programId).name).join(', ') || 'belum ada'}) berhenti ditagih sampai siswa kembali.`}</p>${UI.field('Hari pertama cuti', `<input id="lvFrom" type="date" class="input" value="${S.TODAY}" ${enrollmentId ? '' : `max="${S.TODAY}"`} onchange="B.drawLeave()">`)}<div id="lvOut" class="space-y-2 text-sm"></div>`,
      run() { const from = $('lvFrom').value; if (!enrollmentId && from > S.TODAY) throw new Error('Hari pertama cuti paling lambat hari ini.'); S.startLeave(B.leaveIds, from); if (!enrollmentId) s.status = 'cuti'; S.save(); S.log('Cuti dimulai', `${s.name}${enrollmentId ? `, ${S.program(all[0].programId).name}` : ''}, mulai ${from}`, s.branchId) }, after: () => B.afterLeave?.(s) })
    B.drawLeave()
  },
  drawLeave() {
    const from = $('lvFrom').value; if (!from) return
    const first = from.slice(8) === '01' ? from.slice(0, 7) : S.mAdd(from.slice(0, 7), 1), issued = S.issuedInLeave(B.leaveIds, from), inst = B.leaveIds.flatMap((id) => S.feesOf(id)).filter((f) => f.plan === 'installment')
    $('lvOut').innerHTML = `<ul class="list-disc space-y-1 pl-5 text-muted-foreground"><li>Biaya berkala mulai <b class="text-foreground">${S.mLabel(first)}</b> tidak ditagih, sampai siswa kembali.</li><li>Program yang jumlah bulannya tetap tidak diperpanjang.</li>${inst.length ? `<li>Cicilan ${inst.map((f) => UI.esc(f.name)).join(', ')} tetap ditagih sesuai jadwal.</li>` : ''}</ul>
      ${issued.length ? warn(`Sudah terbit dan belum lunas: ${issued.map((v) => `${texts(v).join(', ')} (${P.rp(v.owed)})`).join('; ')}. Batalkan sendiri bila tidak jadi ditagih.`) : ''}`
  },
  openReturn(studentId, enrollmentId) {
    const s = S.student(studentId), ids = B.leaveIds = S.enrollmentsOf(studentId).filter((e) => S.openPause(e.id) && (!enrollmentId || e.id === enrollmentId)).map((e) => e.id), since = ids.map((id) => S.openPause(id).fromOn).sort()[0]
    ask({ title: enrollmentId ? `Lanjutkan ${S.program(S.enrollmentsOf(studentId).find((e) => e.id === enrollmentId).programId).name}` : `${s.name} kembali`, label: enrollmentId ? 'Lanjutkan' : 'Aktifkan lagi',
      toast: (made) => made.length ? `Aktif lagi. ${made.length} tagihan terbit untuk ${S.mLabel(S.TODAY.slice(0, 7))}.` : 'Aktif lagi. Tidak ada tagihan yang terbit sekarang.',
      body: `<p class="text-sm">Cuti sejak ${since ? UI.date(since) : '-'}.${!enrollmentId && ids.length > 1 ? ' Cuti semua programnya ikut berakhir.' : ''}</p>${UI.field('Hari pertama masuk lagi', `<input id="rtBack" type="date" class="input" value="${S.TODAY}" max="${S.TODAY}" onchange="B.drawReturn()">`)}<div id="rtOut" class="text-sm text-muted-foreground"></div>`,
      run() { const back = $('rtBack').value, made = S.endLeave(ids, back); let note = ''; if (!enrollmentId) { if (s.teacherId && S.canAssign(s.teacherId, s.id)) { s.teacherId = null; note = ', guru dilepas karena kuota penuh' } s.status = 'aktif' } S.save(); S.log('Cuti berakhir', `${s.name}, masuk lagi ${back}${note}`, s.branchId); return made }, after: () => B.afterLeave?.(s) })
    B.drawReturn()
  },
  drawReturn() {
    const back = $('rtBack').value, now = S.TODAY.slice(0, 7); if (!back) return
    $('rtOut').innerHTML = back <= `${now}-01` ? `Tanggal 1 ${S.mLabel(now)} tidak termasuk cuti, jadi biaya ${S.mLabel(now)} <b class="text-foreground">ditagih sekarang</b> bila belum terbit.` : `Tanggal 1 ${S.mLabel(now)} masih masa cuti, jadi biaya ${S.mLabel(now)} <b class="text-foreground">tidak ditagih</b>. Tagihan berikutnya ${S.mLabel(S.mAdd(now, 1))}.`
  },

  // ---- discounts on a copied fee (SPEC §6.9)
  openDiscount(feeId) {
    const f = B.discFee = db.fees.find((x) => x.id === feeId), e = db.enrollments.find((x) => x.id === f.enrollmentId), s = S.student(e.studentId), have = S.discountsOf(feeId), next = S.mAdd(S.TODAY.slice(0, 7), 1)
    ask({ title: `Diskon ${f.name}`, label: 'Pasang diskon', toast: 'Diskon dipasang. Tagihan yang sudah terbit tidak berubah.',
      body: `<p class="text-sm text-muted-foreground">${UI.esc(s.name)}, ${S.program(f.programId).name}. Hanya untuk biaya ini.</p>${have.length ? `<ul class="divide-y rounded-lg border text-sm">${have.map((d) => `<li class="flex items-center gap-2 p-3"><span class="flex-1">${UI.esc(d.name)} ${S.discountText(d)}<span class="block text-xs text-muted-foreground">${S.mLabel(d.from)} – ${d.to ? S.mLabel(d.to) : 'seterusnya'}</span></span>${!d.to || d.to > S.TODAY.slice(0, 7) ? `<button class="btn btn-ghost btn-sm" onclick="B.endDiscount(${d.id},${feeId})">Akhiri</button>` : ''}</li>`).join('')}</ul>` : ''}
        ${UI.field('Tambah diskon', `<select id="dcId" class="input" onchange="B.drawDiscount()">${db.discounts.filter((d) => d.active).map((d) => `<option value="${d.id}">${UI.esc(d.name)} (${S.discountText(d)})</option>`).join('')}</select>`)}
        <div class="grid gap-3 sm:grid-cols-2">${UI.field('Mulai bulan', `<input id="dcFrom" type="month" class="input" value="${next}" onchange="B.drawDiscount()">`)}${UI.field('Sampai bulan', '<input id="dcTo" type="month" class="input" onchange="B.drawDiscount()">', 'Kosongkan bila seterusnya.')}</div><div id="dcOut" class="rounded-lg bg-muted/60 p-3 text-sm"></div>`,
      run() { const d = db.discounts.find((x) => x.id === +$('dcId').value); S.attachDiscount(feeId, d.id, $('dcFrom').value, $('dcTo').value || null); S.log('Diskon dipasang', `${s.name}, ${f.name}: ${d.name} ${S.discountText(d)}`, s.branchId) } })
    B.drawDiscount()
  },
  drawDiscount() {
    const d = db.discounts.find((x) => x.id === +$('dcId').value), e = db.enrollments.find((x) => x.id === B.discFee.enrollmentId), rows = S.discountPreview(B.discFee, e.startOn, { ...d, from: $('dcFrom').value, to: $('dcTo').value || null }, 4)
    $('dcOut').innerHTML = '<div class="text-xs text-muted-foreground">Tagihan berikutnya</div>' + (rows.map((x) => kv(UI.esc(x.text), `${x.amount < x.price ? `<s class="text-xs text-muted-foreground">${P.rp(x.price)}</s> ` : ''}${P.rp(x.amount)}`)).join('') || '<p>Tidak ada lagi yang akan ditagih.</p>')
  },
  endDiscount(id, feeId) {
    const d = db.feeDiscounts.find((x) => x.id === id), now = S.TODAY.slice(0, 7), s = S.student(db.enrollments.find((e) => e.id === B.discFee.enrollmentId).studentId)
    S.endDiscount(id, now); S.log('Diskon diakhiri', `${s.name}, ${B.discFee.name}: ${d.name}, terakhir ${S.mLabel(now)}`, s.branchId); refresh(); B.openDiscount(feeId)
    P.toast(d.from > now ? 'Diskon dihapus sebelum sempat dipakai.' : `Diskon berakhir setelah ${S.mLabel(now)}.`)
  },

  // ---- invoice detail: lines, receipts, balance used, credit notes, voiding
  openDetail(id) {
    B.shown = id
    const v = db.invoices.find((x) => x.id === id), s = S.student(v.studentId), pays = S.paymentsOf(id), notes = S.notesOf(id), uses = db.balance.filter((b) => b.kind === 'pakai' && b.invoiceId === id), credited = v.voided ? 0 : v.total - v.paid - v.owed, base = v.lateOf && db.invoices.find((x) => x.id === v.lateOf), late = S.lateFeeOf(id), wait = v.owed && S.waitingFor(id)
    const undo = (call, label) => central() ? `<button class="btn btn-ghost btn-sm shrink-0 text-destructive" onclick="${call}" title="${label}" aria-label="${label}">${icon('undo-2')}</button>` : ''
    const block = (title, rows) => rows.length ? `<div class="space-y-2"><h3 class="text-sm font-medium">${title}</h3><ul class="divide-y rounded-lg border">${rows.join('')}</ul></div>` : ''
    $('detailBody').innerHTML = `<div class="flex items-start justify-between gap-3"><div class="min-w-0"><a class="font-medium hover:underline" href="app-kartu.html?id=${s.id}">${UI.esc(s.name)}</a><div class="font-mono text-xs text-muted-foreground">${v.number}</div><div class="text-sm text-muted-foreground">terbit ${UI.date(v.issuedOn)}, jatuh tempo ${UI.date(v.dueOn)}</div></div>${UI.billBadge(S.state(v))}</div>
      ${v.voided ? `<p class="text-sm text-muted-foreground">Alasan: ${UI.esc(v.reason)}. ${v.lateOf ? 'Denda ini tidak akan terbit lagi.' : S.linesOf(id).some((l) => l.holds) ? 'Periode ini tidak ditagih lagi.' : 'Boleh ditagih ulang.'}</p>` : ''}
      ${base ? `<p class="text-sm text-muted-foreground">Denda untuk <button class="text-primary underline" onclick="B.openDetail(${base.id})">${base.number}</button>. Satu tagihan hanya kena denda satu kali.</p>` : ''}
      ${late ? `<p class="text-sm text-muted-foreground">Dendanya: <button class="text-primary underline" onclick="B.openDetail(${late.id})">${late.number}</button>${late.voided ? ' (dihapus)' : ''}.</p>` : ''}
      ${wait ? warn(`Transfer ${P.rp(wait.amount)} menunggu verifikasi. <a class="font-medium underline" href="app-transfer.html">Buka Transfer</a>`) : ''}
      <div class="rounded-lg border p-4 text-sm">${S.linesOf(id).map((l) => `<div class="border-b pb-2 mb-2 last-of-type:mb-0">${kv(`${UI.esc(l.text)}${l.discount ? `<span class="block text-xs">harga ${P.rp(l.price)}, diskon ${P.rp(l.discount)}</span>` : ''}`, P.rp(l.amount))}${!v.voided && central() && l.amount > S.creditedOn(l.id) ? `<button class="text-xs text-primary underline" onclick="B.openNote(${l.id})">Nota kredit</button>` : ''}</div>`).join('')}
        ${kv('Total', P.rp(v.total), 'font-medium')}${credited ? kv('Nota kredit', `−${P.rp(credited)}`) : ''}${kv('Dibayar', P.rp(v.paid))}${kv('Sisa', P.rp(v.owed), 'font-medium')}</div>
      ${block('Kwitansi', pays.map((p) => `<li class="flex items-center gap-2 p-3 text-sm ${p.voided ? 'text-muted-foreground' : ''}"><span class="min-w-0 flex-1"><a class="font-mono text-xs text-primary ${p.voided ? 'line-through' : ''}" href="kwitansi.html?id=${p.id}">${p.number}</a><span class="block text-xs text-muted-foreground">${UI.date(p.paidOn)} · ${p.method}${p.voided ? ` · dibatalkan: ${UI.esc(p.voidReason)}` : p.sentAt ? ' · WA terkirim' : ''}</span></span>
        <span class="text-right tabular-nums ${p.voided ? 'line-through' : ''}">${P.rp(sum(S.allocationsOf(p.id).filter((a) => a.invoiceId === id), (a) => a.amount))}<span class="block text-xs text-muted-foreground">dari ${P.rp(p.amount)}</span></span>${p.voided ? '' : undo(`B.openVoid('payment',${p.id})`, 'Batalkan kwitansi')}</li>`))}
      ${block('Saldo dipakai', uses.map((b) => { const off = S.useUndone(b); return `<li class="flex items-center gap-2 p-3 text-sm ${off ? 'text-muted-foreground' : ''}"><span class="flex-1">${UI.date(b.at)}<span class="block text-xs text-muted-foreground">${b.by === 'sistem' ? 'otomatis saat terbit' : b.by}${off ? ' · dibatalkan' : ''}</span></span><span class="tabular-nums ${off ? 'line-through' : ''}">${P.rp(-b.delta)}</span>${off ? '' : undo(`B.undoUse(${b.id})`, 'Batalkan pemakaian saldo')}</li>` }))}
      ${block('Nota kredit', notes.map((n) => `<li class="flex items-center gap-2 p-3 text-sm ${n.voided ? 'text-muted-foreground' : ''}"><span class="min-w-0 flex-1">${UI.esc(n.reason)}<span class="block text-xs text-muted-foreground">${UI.date(n.at)} · ${UI.esc(line(n.lineId).text)}${n.toBalance ? ` · ${P.rp(n.toBalance)} ke saldo` : ''}${n.voided ? ` · dibatalkan: ${UI.esc(n.voidReason)}` : ''}</span></span><span class="tabular-nums ${n.voided ? 'line-through' : ''}">−${P.rp(n.amount)}</span>${n.voided ? '' : undo(`B.voidNote(${n.id})`, 'Batalkan nota kredit')}</li>`))}
      ${!pays.length && !uses.length && !v.voided ? '<p class="text-sm text-muted-foreground">Belum ada pembayaran.</p>' : ''}
      ${central() || v.voided ? '' : '<p class="text-xs text-muted-foreground">Nota kredit, batal kwitansi, dan batal pemakaian saldo hanya oleh Admin Pusat.</p>'}
      ${v.voided ? '' : `<div class="flex flex-wrap gap-2">${v.owed ? `<button class="btn btn-primary btn-sm" onclick="P.close('detail');B.openPay(${s.id},${id})">Bayar</button>${B.sendButton(s, [v], 'btn btn-outline btn-sm', true)}` : ''}<button class="btn btn-outline btn-sm" onclick="B.openVoid('invoice',${id})">${v.lateOf ? 'Hapus denda' : 'Batalkan tagihan'}</button></div>`}`
    P.open('detail')
  },
  /** Said before a package stops being paid: its used sessions are owed again. */
  usedWarn(lineIds) { const n = S.usedOn(lineIds); return n ? warn(`Paket sesinya sudah dipakai ${n} sesi. Setelah dibatalkan, sesi itu menjadi hutang sampai paketnya dibayar.`) : '' },
  openVoid(kind, id) {
    const p = kind === 'payment' && db.payments.find((x) => x.id === id), v = kind === 'invoice' && db.invoices.find((x) => x.id === id), late = v && v.lateOf, s = S.student((p || v).studentId)
    const label = p ? 'Batalkan kwitansi' : late ? 'Hapus denda' : 'Batalkan tagihan'
    ask({ title: label, label, danger: true, toast: p ? 'Kwitansi dibatalkan.' : late ? 'Denda dihapus dan tidak akan terbit lagi.' : 'Tagihan dibatalkan.',
      body: `<p class="text-sm text-muted-foreground">${p ? `${p.number}, ${P.rp(p.amount)}. Tagihannya kembali belum dibayar dan entri kasnya dicoret. Nomor ini tidak dipakai lagi.${S.extrasOf(p).some((x) => /saldo/.test(x.text)) ? ' Kelebihan bayarnya diambil lagi dari saldo.' : ''}` : `${UI.esc(s.name)}, ${texts(v).join(', ')}.`}</p>${B.usedWarn(p ? S.allocationsOf(id).map((a) => a.lineId) : S.linesOf(id).map((l) => l.id))}${reasonField()}
        ${v && !late ? check('vAgain', 'Boleh ditagih ulang', 'Centang bila tagihannya salah dan harus terbit lagi. Bila tidak, periode ini tidak akan ditagih lagi.') : ''}`,
      run() { const r = reason(); if (p) S.voidPayment(id, r); else S.voidInvoice(id, r, !!$('vAgain')?.checked); S.log(p ? 'Kwitansi dibatalkan' : late ? 'Denda dihapus' : 'Tagihan dibatalkan', `${(p || v).number}: ${r}`, s.branchId) } })
  },
}
})()
