// Shared by the prototype's public pages: header, footer, icons, the WhatsApp help and the "not in the prototype" notice.
// The real pages are rendered on the server and need no script; this file only stands in for that.
(() => {
  const KEY = 'websiap-website-proto-v1'
  // The number is an example. The page never opens it: a click shows the message instead.
  const DEFAULTS = { on: true, number: '0812-0000-0000', message: 'Halo WebSIAP, saya ingin bertanya tentang {aplikasi}.' }
  const read = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...DEFAULTS } } }
  const save = value => localStorage.setItem(KEY, JSON.stringify(value))
  const reset = () => localStorage.removeItem(KEY)
  /** `0812-3456-7890`, `+62 812…` or `812…` as `62812…`; '' stays ''; null when it is not a mobile number. */
  const digits = typed => {
    const text = typed.trim()
    if (!text) return ''
    if (!/^[+\d\s().-]+$/.test(text)) return null
    const number = text.replace(/\D/g, '').replace(/^0/, '62').replace(/^8/, '628')
    return /^628\d{7,12}$/.test(number) ? number : null
  }
  const messageFor = (settings, app) => settings.message.replaceAll('{aplikasi}', app || 'aplikasi WebSIAP')
  const linkFor = (settings, app) => `https://wa.me/${digits(settings.number)}?text=${encodeURIComponent(messageFor(settings, app))}`
  const shown = settings => settings.on && !!digits(settings.number)
  const icon = (name, size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.ICONS[name] || ''}</svg>`
  window.WA = { DEFAULTS, read, save, reset, digits, messageFor, linkFor, shown }
  window.icon = icon

  // "Dikirim ke mana" of the example app: what the admin form saves and the app page shows.
  const SENT_KEY = 'websiap-website-proto-kirim-v1'
  const OFFERED = '0.3.0'
  const SENT_DEFAULTS = { checked: true, version: OFFERED, rows: [
    { service: 'Google (huruf tampilan)', what: 'Alamat internet (IP) perangkat yang membuka aplikasi', when: 'selalu' },
    { service: 'WhatsApp', what: 'Nomor orang tua dan isi pesan, misalnya nama siswa dan jumlah tagihan', when: 'tombol' },
    { service: 'Login Google', what: 'Google mengetahui siapa yang masuk ke aplikasi', when: 'nyala' },
    { service: 'Asisten AI pilihan Anda', what: 'Data yang diminta asisten itu dari aplikasi', when: 'nyala' },
  ] }
  const WHEN = { selalu: 'Selalu', tombol: 'Saat tombolnya ditekan', nyala: 'Hanya kalau Anda nyalakan' }
  const escape = text => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
  window.SENT = {
    WHEN, OFFERED, escape,
    read: () => { try { return JSON.parse(localStorage.getItem(SENT_KEY)) || structuredClone(SENT_DEFAULTS) } catch { return structuredClone(SENT_DEFAULTS) } },
    save: value => localStorage.setItem(SENT_KEY, JSON.stringify(value)),
    reset: () => localStorage.removeItem(SENT_KEY),
    // Never "nothing is sent" unless somebody checked it, and then only for that version.
    html({ checked, version, rows }) {
      const list = rows.length ? `<ul class="kirim">${rows.map(row => `<li><b>${escape(row.service)}</b><span>${escape(row.what)}</span><small>${WHEN[row.when]}</small></li>`).join('')}</ul>` : ''
      if (!checked) return `${list}<p>${rows.length ? 'Daftar ini belum selesai kami periksa.' : 'Belum kami periksa. Jangan anggap tidak ada data yang dikirim.'}</p>`
      const stale = version === OFFERED ? '' : ` Versi yang dipasang sekarang ${OFFERED}, jadi daftarnya bisa berubah.`
      return `${list}<p>${rows.length ? 'Diperiksa' : 'Kami tidak menemukan pengiriman ke layanan lain. Diperiksa'} pada versi ${escape(version)}.${stale}</p>`
    },
  }

  const header = `
    <p class="proto-bar"><a href="index.html">Prototipe: daftar layar</a></p>
    <a class="skip" href="#isi">Lewati ke isi</a>
    <header class="bar">
      <a class="mark" href="beranda.html" aria-label="WebSIAP, beranda"><img class="wordmark" src="assets/logo-websiap.svg" alt="WebSIAP" width="151" height="32"></a>
      <nav class="bar-nav" aria-label="Navigasi utama">
        <a href="beranda.html#aplikasi">Aplikasi</a>
        <a href="kenapa-cloudflare.html">Kenapa Cloudflare</a>
        <a href="data-anda.html">Data Anda</a>
        <a href="beranda.html#cara">Cara memasang</a>
      </nav>
      <div class="bar-account">
        <a class="button button-small" href="#" data-soon="Di situs asli, tombol ini membuka halaman Masuk yang sudah ada, dengan tombol Masuk dengan Google. Akun dibuat saat pertama kali masuk.">Masuk</a>
      </div>
    </header>`
  const footer = `
    <footer class="kaki">
      <div class="kaki-isi">
        <div class="kaki-merek">
          <img src="assets/logo-websiap.svg" alt="WebSIAP" width="132" height="28">
          <p>Aplikasi yang berjalan di akun Cloudflare milik Anda sendiri.</p>
          <a class="tautan-wa" data-wa href="#">${icon('message-circle', 18)}Tanya lewat WhatsApp</a>
        </div>
        <nav aria-label="Aplikasi"><h2>Aplikasi</h2><ul>
          <li><a href="beranda.html#demo">Yang bisa dicoba</a></li>
          <li><a href="beranda.html#aplikasi">Semua aplikasi</a></li>
          <li><a href="beranda.html#teknis">Untuk yang paham teknis</a></li>
        </ul></nav>
        <nav aria-label="Bantuan"><h2>Bantuan</h2><ul>
          <li><a href="rencana.html#panduan">Panduan</a></li>
          <li><a href="kenapa-cloudflare.html">Kenapa Cloudflare</a></li>
          <li><a href="data-anda.html">Data Anda</a></li>
          <li><a href="rencana.html#biaya">Biaya</a></li>
        </ul></nav>
        <nav aria-label="WebSIAP"><h2>WebSIAP</h2><ul>
          <li><a href="rencana.html#tentang">Tentang &amp; Kontak</a></li>
          <li><a href="rencana.html#privasi">Privasi</a></li>
          <li><a href="rencana.html#ketentuan">Ketentuan</a></li>
        </ul></nav>
      </div>
      <p class="kaki-catatan">WebSIAP bukan bagian dari Cloudflare. Cloudflare adalah merek milik Cloudflare, Inc.</p>
    </footer>`

  document.addEventListener('DOMContentLoaded', () => {
    const page = document.querySelector('.lp')
    if (page) { page.insertAdjacentHTML('afterbegin', header); page.insertAdjacentHTML('beforeend', footer) }
    for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon, node.dataset.size || 20)

    for (const node of document.querySelectorAll('[data-kirim]')) node.innerHTML = window.SENT.html(window.SENT.read())
    const settings = read()
    // Off or without a number: nothing about WhatsApp stays on the page.
    for (const node of document.querySelectorAll('[data-wa], [data-wa-block]')) if (!shown(settings)) node.remove()
    for (const node of document.querySelectorAll('[data-wa]')) node.href = linkFor(settings, node.dataset.wa)

    const dialog = document.createElement('dialog')
    dialog.className = 'proto-dialog'
    dialog.setAttribute('aria-label', 'Catatan prototipe')
    dialog.innerHTML = '<form method="dialog"><p class="proto-label">Catatan prototipe</p><div></div><button class="button button-small">Tutup</button></form>'
    document.body.append(dialog)
    const tell = text => { dialog.querySelector('div').textContent = text; dialog.showModal() }
    document.addEventListener('click', event => {
      const target = event.target.closest('[data-soon], [data-wa]')
      if (!target) return
      event.preventDefault()
      tell(target.dataset.soon || `Di situs asli, WhatsApp terbuka ke nomor ${settings.number} dengan pesan: “${messageFor(settings, target.dataset.wa)}”`)
    })
  })
})()
