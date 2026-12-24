// Sample data and the clock rules of the prototype (they mirror docs/mizwala/SPEC.md; not the app's code).
window.D = {
  mosque: { name: 'Masjid Al-Hidayah', long: 'Masjid Jami’ Baitul Muttaqin Perumahan Griya Asri Sejahtera', address: 'Jl. Melati No. 12, Depok' },
  date: 'Selasa, 22 Desember 2026',
  hijri: '12 Rajab 1448 H',
  event: '48 hari menuju Ramadhan',
  minor: [['Imsak', '04:01'], ['Terbit', '05:34']],
  prayers: [['Subuh', '04:11', 14], ['Dzuhur', '11:53', 12], ['Ashar', '15:19', 12], ['Maghrib', '18:06', 9], ['Isya', '19:21', 12]], // minutes from adzan to iqomah
  imam: 'Ust. Ahmad Fauzi',
  ticker: ['Kajian Ahad ba’da Subuh: Fiqih Thaharah bersama Ust. Hasan Basri', 'Saldo kas masjid Rp 15.300.000', 'Mohon matikan nada dering selama berada di dalam masjid'],
  slides: [
    { type: 'art', small: 'Selamat datang', title: 'Mari makmurkan masjid' },
    { type: 'list', title: 'Kas masjid', rows: [['Saldo awal', 'Rp 12.500.000'], ['Pemasukan', 'Rp 3.250.000'], ['Pengeluaran', 'Rp 450.000'], ['Saldo', 'Rp 15.300.000']], total: true },
    { type: 'list', title: 'Kajian pekan ini', rows: [['Fiqih Thaharah', 'Ahad 05:00'], ['Tafsir Juz 30', 'Rabu 18:30'], ['Sirah Nabawiyah', 'Jumat 18:30']] },
    { type: 'quote', title: '“Sesungguhnya sholat itu adalah kewajiban yang ditentukan waktunya atas orang-orang yang beriman.”', small: 'QS An-Nisa: 103' },
  ],
  templates: [
    ['mozaik', 'Mozaik', 'Kotak-kotak modern (bento). Untuk masjid yang punya banyak informasi.'],
    ['panggung', 'Panggung', 'Foto memenuhi layar, jadwal di panel bawah. Untuk masjid yang sering memasang poster.'],
    ['fokus', 'Fokus', 'Minimalis: jam dan hitung mundur raksasa, tanpa slide. Untuk ruang besar.'],
    ['klasik', 'Klasik', 'Jadwal di samping, slide di sebelahnya. Susunan lama dengan angka dua kali lebih besar.'],
  ],
  palettes: [['zaitun', 'Zaitun'], ['malam', 'Biru malam'], ['pasir', 'Terang'], ['kontras', 'Kontras tinggi'], ['monokrom', 'Monokrom'], ['pelangi', 'Pelangi (gelap)', 1], ['ceria', 'Ceria (terang)', 1], ['langit', 'Langit (berganti tiap waktu)', 1]], // 1: every prayer has its own colour
  scenes: [['jauh', 'Siang, 1 jam lebih', '13:26:50'], ['biasa', '42 menit lagi', '14:37:00'], ['dekat', 'Mendekati (12 menit)', '15:07:00'], ['menjelang', 'Menjelang adzan', '15:14:30'], ['adzan', 'Adzan', '15:19:05'], ['iqomah', 'Menjelang iqomah', '15:23:05'], ['sholat', 'Sholat', '15:31:05']],
}
D.sec = hms => hms.split(':').reduce((n, x, i) => n + Number(x) * [3600, 60, 1][i], 0)
D.pad = n => String(Math.floor(n)).padStart(2, '0')
D.hm = s => D.pad(s / 3600 % 24) + ':' + D.pad(s % 3600 / 60)
D.left = s => s >= 3600 ? Math.floor(s / 3600) + ':' + D.pad(s % 3600 / 60) + ':' + D.pad(s % 60) : D.pad(s / 60) + ':' + D.pad(s % 60)
/** The next prayer, and the phase at a second of the day: 5 min before, adzan 4 min, wait for iqomah, sholat 10 min. `near`: 15 min or less. */
D.at = s => {
  let phase = 'normal', now = null, ends = 0
  D.prayers.forEach((p, i) => {
    const t = D.sec(p[1]), iq = t + p[2] * 60
    for (const [id, a, b] of [['menjelang', t - 300, t], ['adzan', t, t + 240], ['iqomah', t + 240, iq], ['sholat', iq, iq + 600]]) if (s >= a && s < b) { phase = id; now = i; ends = b - s }
  })
  let next = D.prayers.findIndex(p => D.sec(p[1]) > s), left
  if (next < 0) { next = 0; left = 86400 - s + D.sec(D.prayers[0][1]) } else left = D.sec(D.prayers[next][1]) - s
  // How far the time between the previous adzan and the next one has passed, 0 to 1.
  const span = (D.sec(D.prayers[next][1]) - D.sec(D.prayers[(next + 4) % 5][1]) + 86400) % 86400
  return { phase, now, ends, next, left, near: left <= 900, passed: 1 - left / span }
}
