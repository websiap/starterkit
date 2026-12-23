import { dayDate, rupiah } from '../contract'

// Our own announcement templates (SPEC 8.1). `{field}` takes what was typed; a line whose fields are all empty is left out.

export type TemplateField = { key: string; label: string; type?: 'date' | 'time' | 'textarea'; placeholder?: string }
export type Template = { id: string; name: string; title: string; fields: TemplateField[]; body: string }

const DATE: TemplateField = { key: 'tanggal', label: 'Tanggal', type: 'date' }, TIME: TemplateField = { key: 'jam', label: 'Jam', type: 'time' }
const place = (placeholder: string): TemplateField => ({ key: 'tempat', label: 'Tempat', placeholder })
const WHEN = 'Hari/tanggal: {tanggal}\nPukul: {jam}\nTempat: {tempat}'

export const TEMPLATES: Template[] = [
  { id: 'kerja-bakti', name: 'Kerja bakti', title: 'Kerja bakti', fields: [DATE, TIME, place('Misalnya: depan pos ronda'), { key: 'pekerjaan', label: 'Yang dikerjakan', placeholder: 'Misalnya: membersihkan selokan' }, { key: 'alat', label: 'Alat yang dibawa', placeholder: 'Misalnya: cangkul, sapu lidi' }],
    body: `Kami mengajak setiap rumah mengirim satu orang untuk *kerja bakti* bersama.\n\n${WHEN}\nPekerjaan: {pekerjaan}\nMohon membawa: {alat}\n\nBila berhalangan, silakan kabari pengurus. Terima kasih atas tenaganya.` },
  { id: 'rapat', name: 'Rapat warga', title: 'Rapat warga', fields: [DATE, TIME, place('Misalnya: balai warga'), { key: 'bahasan', label: 'Yang dibahas', type: 'textarea', placeholder: 'Satu baris satu bahasan' }],
    body: `Kami mengundang warga untuk hadir dalam *rapat warga*.\n\n${WHEN}\nYang dibahas:\n{bahasan}\n\nKeputusan rapat berlaku untuk semua, jadi kehadiran satu wakil dari setiap rumah sangat kami harapkan.` },
  { id: 'iuran', name: 'Pengingat iuran', title: 'Pengingat iuran', fields: [{ key: 'bulan', label: 'Untuk bulan' }, { key: 'batas', label: 'Paling lambat', type: 'date' }, { key: 'rekening', label: 'Rekening', placeholder: 'Kosongkan bila hanya tunai' }, { key: 'link', label: 'Link warga' }],
    body: 'Mengingatkan bahwa *iuran {bulan}* sudah bisa dibayar kepada bendahara.\nPaling lambat: {batas}\nTransfer ke: {rekening}\n\nIuran rumah masing-masing bisa dilihat dengan kode rumah di: {link}\n\nAbaikan pesan ini bila sudah membayar. Terima kasih.' },
  { id: 'kas', name: 'Laporan kas', title: 'Laporan kas', fields: [{ key: 'bulan', label: 'Bulan' }, { key: 'masuk', label: 'Uang masuk' }, { key: 'keluar', label: 'Uang keluar' }, { key: 'saldo', label: 'Saldo sekarang' }, { key: 'link', label: 'Link warga' }],
    body: 'Berikut ringkasan *kas {bulan}*.\n\nUang masuk: {masuk}\nUang keluar: {keluar}\n*Saldo: {saldo}*\n\nRincian per kategori: {link}\n\nBila ada yang ingin ditanyakan, silakan hubungi bendahara.' },
  { id: 'duka', name: 'Kabar duka', title: 'Kabar duka', fields: [{ key: 'nama', label: 'Nama almarhum/almarhumah' }, { key: 'keluarga', label: 'Keluarga', placeholder: 'Misalnya: orang tua Bapak Hadi, rumah A-12' }, { key: 'wafat', label: 'Hari berpulang', type: 'date' }, { key: 'rumah', label: 'Rumah duka' }, { key: 'pemakaman', label: 'Pemakaman', placeholder: 'Misalnya: hari ini setelah asar, TPU Cempaka' }],
    body: 'Kabar duka. Telah berpulang *{nama}*.\n{keluarga}\nBerpulang pada: {wafat}\nRumah duka: {rumah}\nPemakaman: {pemakaman}\n\nKami turut berdukacita. Semoga keluarga yang ditinggalkan diberi kekuatan. Warga yang bisa membantu, mohon berkumpul di rumah duka.' },
  { id: 'keamanan', name: 'Keamanan', title: 'Imbauan keamanan', fields: [{ key: 'kejadian', label: 'Yang terjadi', type: 'textarea', placeholder: 'Misalnya: ada orang tak dikenal mencoba membuka pagar' }, { key: 'imbauan', label: 'Yang perlu dilakukan', type: 'textarea', placeholder: 'Satu baris satu langkah' }, { key: 'kontak', label: 'Hubungi', placeholder: 'Misalnya: pos ronda 0812…' }],
    body: '*Imbauan keamanan*\n\n{kejadian}\n\nMohon perhatian semua warga:\n{imbauan}\n\nSegera laporkan hal yang mencurigakan ke: {kontak}' },
  { id: 'pemadaman', name: 'Pemadaman', title: 'Pemadaman', fields: [{ key: 'layanan', label: 'Yang padam', placeholder: 'Listrik atau air' }, DATE, { key: 'jam', label: 'Mulai pukul', type: 'time' }, { key: 'selesai', label: 'Sampai pukul', type: 'time' }, { key: 'wilayah', label: 'Wilayah' }, { key: 'sebab', label: 'Sebab' }],
    body: 'Pemberitahuan *pemadaman {layanan}*.\n\nHari/tanggal: {tanggal}\nMulai pukul: {jam}\nPerkiraan selesai pukul: {selesai}\nWilayah: {wilayah}\nSebab: {sebab}\n\nMohon bersiap lebih awal, terutama bagi yang memerlukan alat kesehatan di rumah.' },
  { id: 'agustus', name: '17 Agustus', title: 'Acara 17 Agustus', fields: [DATE, TIME, place('Misalnya: lapangan RT'), { key: 'acara', label: 'Susunan acara', type: 'textarea', placeholder: 'Satu baris satu acara' }, { key: 'panitia', label: 'Pendaftaran ke' }],
    body: `Mari ramaikan peringatan *Hari Kemerdekaan* di lingkungan kita.\n\n${WHEN}\nAcara:\n{acara}\n\nPendaftaran lomba: {panitia}\n\nPasang bendera di depan rumah masing-masing. Merdeka!` },
]

export const GREETINGS = [
  { id: 'salam', name: "Assalamu'alaikum", open: "Assalamu'alaikum warahmatullahi wabarakatuh.", close: "Wassalamu'alaikum warahmatullahi wabarakatuh." },
  { id: 'sejahtera', name: 'Salam sejahtera', open: 'Salam sejahtera bagi kita semua.', close: '' },
  { id: 'netral', name: 'Netral', open: 'Bapak, Ibu, dan Saudara warga sekalian,', close: '' },
]

/** The announcement: greeting, the template with its fields filled, and who sends it. */
export function compose(template: Template, values: Record<string, string>, greeting: string, community: string): string {
  const types = new Map(template.fields.map(field => [field.key, field.type]))
  const shown = (key: string) => { const value = (values[key] ?? '').trim(), type = types.get(key); return !value ? '' : type === 'date' ? dayDate(value) : type === 'time' ? value.replace(':', '.') : value }
  const lines = template.body.split('\n').flatMap(line => {
    const keys = [...line.matchAll(/\{(\w+)\}/g)].map(match => match[1]!)
    return keys.length && keys.every(key => !shown(key)) ? [] : [line.replace(/\{(\w+)\}/g, (_, key: string) => shown(key))]
  })
  // "Yang dibahas:" with nothing under it goes too.
  const kept = lines.filter((line, i) => !/^[^:]+:$/.test(line) || (lines[i + 1] ?? '') !== '')
  const { open, close } = GREETINGS.find(row => row.id === greeting) ?? GREETINGS[2]!
  return [open, kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), close, community].filter(Boolean).join('\n\n')
}
export const cashValues = (cash: { monthIn: number; monthOut: number; balance: number }) => ({ masuk: rupiah(cash.monthIn), keluar: rupiah(cash.monthOut), saldo: rupiah(cash.balance) })
