/** @jsxImportSource react */
import { rupiah, STUDENT_STATUS_LABEL, type Arrears, type ArrearsItem, type CashItem, type DailyCash, type Me, type SavingsBalanceRow, type SavingsBalances } from '../contract'
import { Letterhead, PrintDocument, printedBy, Signatures } from './print'
import { longDate } from './ReceiptPage'

// The printed reports (A4): each is a document for its reader, not the screen. Rekap kas harian is the cashier's
// handover to the bendahara; Tunggakan is for following up, one class per page; Saldo tabungan is the money the
// school holds for its students on the day.

/** `6281234567890` (as stored) → `0812 3456 7890`, as people write it. */
const phoneLabel = (phone: string) => (phone.startsWith('62') ? `0${phone.slice(2)}` : phone).replace(/(\d{4})(?=\d)/g, '$1 ')

const sum = <T,>(list: T[], value: (item: T) => number) => list.reduce((total, item) => total + value(item), 0)

/** The handover of a day: per staff member the cash to hand over and the transfers, the detail per method, every receipt and slip, voided ones apart, and signatures. */
export function DailyCashPaper({ data, me }: { data: DailyCash; me: Me }) {
  const people = [...Map.groupBy(data.rows, row => row.cashier)].map(([cashier, rows]) => ({
    cashier, cash: sum(rows.filter(r => r.kind === 'cash'), r => r.in - r.out), transfer: sum(rows.filter(r => r.kind === 'transfer'), r => r.in - r.out),
  }))
  const valid = data.items.filter(item => !item.voided)
  const voided = data.items.filter(item => item.voided)
  const cashier = people.length === 1 ? people[0]!.cashier : undefined
  const itemRow = (item: CashItem, index: number) => (
    <tr key={`${item.source}${item.id}`}>
      <td className="num">{index + 1}</td>
      <td className="whitespace-nowrap">{item.number}</td>
      <td>{item.studentName}<div className="muted">{item.nis}</div></td>
      <td>{item.what}{item.voided && item.voidReason ? <div className="muted">Batal: {item.voidReason}</div> : null}</td>
      <td>{item.method}</td>
      {people.length > 1 && <td>{item.cashier}</td>}
      <td className="num">{rupiah(item.amount)}</td>
    </tr>
  )
  const itemHead = <thead><tr><th className="num">No</th><th>Nomor</th><th>Siswa</th><th>Untuk</th><th>Metode</th>{people.length > 1 && <th>Petugas</th>}<th className="num">Jumlah</th></tr></thead>
  return (
    <PrintDocument size="A4" footer={printedBy(me.username)}>
      <Letterhead school={me.school} title="Rekap kas harian" subtitle={<>{longDate(data.date)}{me.role === 'kasir' ? ` · Petugas ${me.username}` : ''}</>} />
      <h2 className="mb-1 font-semibold">Ringkasan</h2>
      <table className="mb-4">
        <thead><tr><th>Petugas</th><th className="num">Tunai (disetor)</th><th className="num">Transfer (sudah di rekening)</th><th className="num">Jumlah</th></tr></thead>
        <tbody>{people.map(p => <tr key={p.cashier}><td>{p.cashier}</td><td className="num">{rupiah(p.cash)}</td><td className="num">{rupiah(p.transfer)}</td><td className="num">{rupiah(p.cash + p.transfer)}</td></tr>)}</tbody>
        <tfoot><tr><td>Total</td><td className="num">{rupiah(sum(people, p => p.cash))}</td><td className="num">{rupiah(sum(people, p => p.transfer))}</td><td className="num">{rupiah(data.in - data.out)}</td></tr></tfoot>
      </table>
      <h2 className="mb-1 font-semibold">Per metode</h2>
      <table className="mb-4">
        <thead><tr><th>Petugas</th><th>Metode</th><th>Sumber</th><th className="num">Transaksi</th><th className="num">Masuk</th><th className="num">Keluar</th><th className="num">Bersih</th></tr></thead>
        <tbody>{data.rows.map((r, index) => <tr key={index}><td>{r.cashier}</td><td>{r.method}</td><td>{r.source === 'pembayaran' ? 'Pembayaran' : 'Tabungan'}</td><td className="num">{r.count}</td><td className="num">{rupiah(r.in)}</td><td className="num">{rupiah(r.out)}</td><td className="num">{rupiah(r.in - r.out)}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={4}>Total</td><td className="num">{rupiah(data.in)}</td><td className="num">{rupiah(data.out)}</td><td className="num">{rupiah(data.in - data.out)}</td></tr></tfoot>
      </table>
      <h2 className="mb-1 font-semibold">Daftar kuitansi dan bukti tabungan ({valid.length})</h2>
      <table className="mb-4">
        {itemHead}
        <tbody>{valid.map(itemRow)}</tbody>
        <tfoot><tr><td colSpan={people.length > 1 ? 6 : 5}>Total</td><td className="num">{rupiah(sum(valid, item => item.amount))}</td></tr></tfoot>
      </table>
      {voided.length > 0 && <>
        <h2 className="mb-1 font-semibold">Dibatalkan ({voided.length}), tidak dihitung</h2>
        <table className="mb-4">{itemHead}<tbody>{voided.map(itemRow)}</tbody></table>
      </>}
      <p className="muted">Pembayaran dari tabungan dan pemindahan lebih bayar tidak tercantum karena tidak ada uang yang berpindah.</p>
      <Signatures left={{ role: 'Diserahkan oleh', name: cashier }} right={{ role: 'Diterima oleh (bendahara)' }} date={longDate(data.date)} />
    </PrintDocument>
  )
}

const itemText = (item: ArrearsItem) => item.months
  ? `${item.typeName} ${item.months} (${item.count} bln)`
  : `${item.typeName}${item.partial ? ' (sisa cicilan)' : ''}`

/** Arrears up to a month: the classes' totals, then each class on its own page with each student's lines and the guardian's number. */
export function ArrearsPaper({ data, me, className }: { data: Arrears; me: Me; className: string | null }) {
  const byClass = [...Map.groupBy(data.students, s => s.classId ?? 0)]
  return (
    <PrintDocument size="A4" footer={printedBy(me.username)}>
      <Letterhead school={me.school} title="Laporan tunggakan" subtitle={<>Tahun ajaran {data.yearName} · jatuh tempo sampai {data.monthLabel}{className ? ` · Kelas ${className}` : ''}</>} />
      <p className="mb-2">Total tunggakan <strong>{rupiah(data.amount)}</strong> dari {data.students.length} siswa. Tagihan bulanan dihitung sampai {data.monthLabel}; tagihan sekali bayar selalu dihitung.{data.uninvoiced > 0 ? ` ${data.uninvoiced} siswa aktif belum ditagih untuk satu jenis pembayaran atau lebih dan tidak masuk hitungan.` : ''}</p>
      {byClass.length > 1 && (
        <table className="mb-4">
          <thead><tr><th>Kelas</th><th className="num">Siswa</th><th className="num">Tunggakan</th></tr></thead>
          <tbody>{data.classes.map(k => <tr key={k.classId ?? 0}><td>{k.className}</td><td className="num">{k.students}</td><td className="num">{rupiah(k.amount)}</td></tr>)}</tbody>
          <tfoot><tr><td>Total</td><td className="num">{data.students.length}</td><td className="num">{rupiah(data.amount)}</td></tr></tfoot>
        </table>
      )}
      {byClass.map(([key, students], index) => (
        <section key={key} className={byClass.length > 1 || index > 0 ? 'page-break' : undefined}>
          <h2 className="mb-1 text-[11pt] font-semibold">Kelas {students[0]!.className ?? 'tanpa kelas'} · {data.yearName}</h2>
          <table>
            <thead><tr><th className="num">No</th><th>NIS</th><th>Nama</th><th>HP wali</th><th>Rincian</th><th className="num">Jumlah</th></tr></thead>
            <tbody>
              {students.map((s, i) => (
                <tr key={s.studentId}>
                  <td className="num">{i + 1}</td><td>{s.nis}</td><td>{s.name}</td><td className="whitespace-nowrap">{s.guardianPhone ? phoneLabel(s.guardianPhone) : '–'}</td>
                  <td>{s.items.map(item => <div key={item.typeName} className="flex justify-between gap-3"><span>{itemText(item)}</span><span className="num">{rupiah(item.amount)}</span></div>)}</td>
                  <td className="num font-semibold">{rupiah(s.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={5}>Jumlah kelas {students[0]!.className ?? 'tanpa kelas'} ({students.length} siswa)</td><td className="num">{rupiah(sum(students, s => s.amount))}</td></tr></tfoot>
          </table>
        </section>
      ))}
    </PrintDocument>
  )
}

/** A balance's place: its class in the active year, or a graduate's, leaver's or archived student's status and last class. */
export const placeOf = (s: SavingsBalanceRow) => s.group === 'kelas' ? s.className!
  : s.group === 'tanpa' ? 'Tanpa kelas'
  : [s.group === 'arsip' ? `Diarsipkan (${STUDENT_STATUS_LABEL[s.status].toLowerCase()})` : STUDENT_STATUS_LABEL[s.status], s.lastClass].filter(Boolean).join(' · ')

/** Every balance on the day (or those of `filter`), per class with subtotals, then what graduates, leavers and archived students have not taken. */
export function SavingsPaper({ data, me, filter }: { data: SavingsBalances; me: Me; filter?: string }) {
  const groups = data.classes.map(k => ({ k, students: data.students.filter(s => s.groupKey === k.key) }))
  return (
    <PrintDocument size="A4" footer={printedBy(me.username)}>
      <Letterhead school={me.school} title="Saldo tabungan siswa" subtitle={`Per ${longDate(me.today)}${filter ? ` · ${filter}` : ''}`} />
      {data.classes.length > 1 && <table className="mb-4">
        <thead><tr><th>Kelompok</th><th className="num">Siswa</th><th className="num">Saldo</th></tr></thead>
        <tbody>{data.classes.map(k => <tr key={k.key}><td>{k.group === 'kelas' ? `Kelas ${k.className}` : k.className}</td><td className="num">{k.students}</td><td className="num">{rupiah(k.balance)}</td></tr>)}</tbody>
        <tfoot><tr><td>Total</td><td className="num">{data.students.length}</td><td className="num">{rupiah(data.balance)}</td></tr></tfoot>
      </table>}
      {groups.map(({ k, students }) => (
        <section key={k.key} className="mb-4">
          <h2 className="mb-1 font-semibold">{k.group === 'kelas' ? `Kelas ${k.className}` : k.className}</h2>
          <table>
            <thead><tr><th className="num w-8">No</th><th className="w-24">NIS</th><th>Nama</th>{k.group !== 'kelas' && <th>Keterangan</th>}<th className="num">Saldo</th></tr></thead>
            <tbody>{students.map((s, i) => <tr key={s.studentId}><td className="num">{i + 1}</td><td>{s.nis}</td><td>{s.name}</td>{k.group !== 'kelas' && <td>{placeOf(s)}</td>}<td className="num">{rupiah(s.balance)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={k.group === 'kelas' ? 3 : 4}>Jumlah</td><td className="num">{rupiah(k.balance)}</td></tr></tfoot>
          </table>
        </section>
      ))}
    </PrintDocument>
  )
}
