import { useRequestContext } from 'hono/jsx-renderer'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import { PERF_LABEL, PERF_STRATEGIES, scoreLevel } from '@/features/monitor/contract'
import { UPDATE_KIND_LABEL, type UpdateKind } from '@/features/sites/contract'
import type { PublicReport, ReportData, ReportPerf } from '@/features/reports/contract'
import type { Env } from '@/server/types'
import { LOCALE } from '@/locale'

// SPEC section 11: the client report a secret link opens. Server-rendered with the plain public stylesheet and its own
// rules below (the installation's logo and accent colour), so it prints to PDF from the browser as it looks. Hono JSX
// escapes every text from the database.

const KINDS: UpdateKind[] = ['plugin', 'theme', 'core', 'translation', 'connector']
const percent = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 })
const seconds = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 })
const showUptime = (value: number | null) => value === null ? '-' : `${percent.format(value)}%`
const showMs = (ms: number | null) => ms === null ? '-' : ms < 1000 ? `${ms} ms` : `${seconds.format(ms / 1000)} s`
function showMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} menit`
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? `${hours} jam ${minutes % 60} menit` : `${hours} jam`
}

const CSS = `
.report{max-width:960px;margin:0 auto;padding:32px 24px 48px;color:#262c29;line-height:1.5}
.report-head{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-bottom:20px;border-bottom:3px solid var(--accent)}
.report-head .brand-logo{max-height:48px;max-width:200px}
.report-head .who{font-weight:600;font-size:18px}
.report h1{font-size:26px;margin:4px 0 0}
.report .meta{color:var(--muted);font-size:13px}
.report h2{font-size:17px;margin:32px 0 12px;color:var(--accent)}
.report section{break-inside:avoid}
.figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:24px}
.figure{border:1px solid var(--border);border-radius:8px;padding:12px 14px}
.figure dt{font-size:12px;color:var(--muted)}
.figure dd{margin:2px 0 0;font-size:22px;font-weight:650;font-variant-numeric:tabular-nums}
.table-wrap{overflow-x:auto}
.report table{width:100%;border-collapse:collapse;font-size:13px}
.report th,.report td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--border);vertical-align:top}
.report th{font-size:12px;color:var(--muted);font-weight:600}
.report td.num,.report th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.report tr{break-inside:avoid}
.score{font-weight:700}.score.good{color:#1e7d46}.score.average{color:#b26b00}.score.poor{color:#c0362c}
.report .empty{color:var(--muted);font-size:13px}
.report .note{white-space:pre-wrap;border-left:3px solid var(--accent);padding:4px 0 4px 14px}
.report .small{font-size:12px;color:var(--muted)}
.print-bar{display:flex;justify-content:flex-end;margin-bottom:16px}
.print-bar button{font:inherit;font-size:13px;font-weight:600;background:var(--accent);color:#fff;border:0;border-radius:7px;padding:9px 16px;cursor:pointer}
@media print{.print-bar{display:none}.table-wrap{overflow:visible}.report{padding:0;max-width:none}body{background:#fff}@page{margin:16mm}}
@media (max-width:640px){.report-head{flex-direction:column}.report table{font-size:12px}.hide-small{display:none}}
`

export function ReportView({ report }: { report: PublicReport }) {
  const settings = useRequestContext<Env>().get('publicSettings')
  const { logo } = brandOf(settings)
  const title = siteTitle(settings)
  const date = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', timeZone: report.time_zone })
  const dateTime = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: report.time_zone })
  const { data } = report
  // The end is the first moment after the period: the last day shown is the one before it.
  const lastDay = new Date(Date.parse(report.period_end) - 1)
  // Reports made before 0.5 have no backups: their page stays as it was.
  const withBackups = data.totals.backups !== undefined
  return <>
    <style dangerouslySetInnerHTML={{ __html: CSS }} />
    <main class="report">
      <div class="print-bar"><button type="button" id="print-report">Cetak / simpan PDF</button></div>
      <header class="report-head">
        <div>
          <p class="meta">Laporan perawatan situs</p>
          <h1>{report.period_label}</h1>
          <p class="meta">{report.client_name} · {date.format(new Date(report.period_start))} sampai {date.format(lastDay)}</p>
        </div>
        <div>{logo ? <img class="brand-logo" src={logo.light} alt={title} /> : <span class="who">{title}</span>}</div>
      </header>

      <dl class="figures">
        <Figure label="Situs">{data.sites.length}</Figure>
        <Figure label="Pembaruan berhasil">{data.totals.updates}</Figure>
        <Figure label="Uptime">{showUptime(data.totals.uptime)}</Figure>
        <Figure label="Gangguan">{data.totals.incidents}</Figure>
        <Figure label="Kerentanan ditutup">{data.totals.fixed}</Figure>
        {data.totals.backups !== undefined && <Figure label="Backup berhasil">{data.totals.backups}</Figure>}
      </dl>

      {report.note && <section><h2>Catatan</h2><p class="note">{report.note}</p></section>}

      <section>
        <h2>Ringkasan per situs</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Situs</th><th class="num">Pembaruan</th><th class="num">Uptime</th><th class="num">Gangguan</th><th class="num hide-small">Waktu turun</th><th class="num">Kerentanan ditutup</th>{withBackups && <th class="num">Backup</th>}</tr></thead>
          <tbody>{data.sites.map(site => <tr>
            <td><strong>{site.name}</strong>{site.url && <div class="small">{site.url.replace(/^https:\/\//, '')}</div>}</td>
            <td class="num">{Object.values(site.updates).reduce((a, b) => a + b, 0)}</td>
            <td class="num">{showUptime(site.uptime)}</td>
            <td class="num">{site.incidents}</td>
            <td class="num hide-small">{site.downtime_min ? showMinutes(site.downtime_min) : '-'}</td>
            <td class="num">{site.fixed}</td>
            {withBackups && <td class="num">{site.backups?.done ?? 0}{site.backups?.last_at && <div class="small">terakhir {date.format(new Date(site.backups.last_at))}</div>}</td>}
          </tr>)}</tbody>
        </table></div>
        <p class="small">Uptime dihitung dari pemeriksaan beranda selama hari-hari bulan ini (UTC).</p>
      </section>

      <section>
        <h2>Pembaruan</h2>
        {data.updates.length ? <>
          <p class="small">{KINDS.map(kind => ({ kind, n: data.sites.reduce((sum, site) => sum + site.updates[kind], 0) })).filter(row => row.n)
            .map(row => `${UPDATE_KIND_LABEL[row.kind]} ${row.n}`).join(' · ')}</p>
          <div class="table-wrap"><table>
            <thead><tr><th>Waktu</th><th>Situs</th><th>Jenis</th><th>Yang diperbarui</th></tr></thead>
            <tbody>{data.updates.map(update => <tr>
              <td class="num">{dateTime.format(new Date(update.at))}</td><td>{update.site}</td><td>{UPDATE_KIND_LABEL[update.kind]}</td><td>{update.target}</td>
            </tr>)}</tbody>
          </table></div>
          <More count={data.more.updates} />
        </> : <p class="empty">Tidak ada pembaruan pada periode ini.</p>}
      </section>

      <section>
        <h2>Kerentanan yang ditutup</h2>
        {data.fixed.length ? <>
          <div class="table-wrap"><table>
            <thead><tr><th>Waktu</th><th>Situs</th><th>Komponen</th><th>Kerentanan</th></tr></thead>
            <tbody>{data.fixed.map(item => <tr>
              <td class="num">{dateTime.format(new Date(item.at))}</td><td>{item.site}</td><td>{item.name}</td><td>{item.title}</td>
            </tr>)}</tbody>
          </table></div>
          <More count={data.more.fixed} />
        </> : <p class="empty">Tidak ada kerentanan yang ditutup pada periode ini.</p>}
      </section>

      <section>
        <h2>Gangguan</h2>
        {data.incident_list.length ? <>
          <div class="table-wrap"><table>
            <thead><tr><th>Mulai</th><th>Selesai</th><th>Situs</th><th>Masalah</th></tr></thead>
            <tbody>{data.incident_list.map(incident => <tr>
              <td class="num">{dateTime.format(new Date(incident.started_at))}</td>
              <td class="num">{incident.ended_at ? dateTime.format(new Date(incident.ended_at)) : 'Belum selesai'}</td>
              <td>{incident.site}</td><td>{incident.problem}</td>
            </tr>)}</tbody>
          </table></div>
          <More count={data.more.incidents} />
        </> : <p class="empty">Tidak ada gangguan pada periode ini.</p>}
      </section>

      <Performance data={data} format={dateTime} />

      <p class="small" style="margin-top:40px">Dibuat {date.format(new Date(report.created_at))} oleh {title}. Angka di laporan ini tidak berubah setelah dibuat.</p>
    </main>
    <script dangerouslySetInnerHTML={{ __html: "document.getElementById('print-report').addEventListener('click',function(){window.print()})" }} />
  </>
}

function Figure({ label, children }: { label: string; children: unknown }) {
  return <div class="figure"><dt>{label}</dt><dd>{children}</dd></div>
}

const More = ({ count }: { count: number }) => count > 0 ? <p class="small">dan {count} lainnya.</p> : null

function Performance({ data, format }: { data: ReportData; format: Intl.DateTimeFormat }) {
  const measured = data.sites.filter(site => PERF_STRATEGIES.some(strategy => site.performance[strategy]))
  return <section>
    <h2>Performa</h2>
    {measured.length ? <>
      <div class="table-wrap"><table>
        <thead><tr><th>Situs</th>{PERF_STRATEGIES.map(strategy => <th class="num">{PERF_LABEL[strategy]}</th>)}<th class="num hide-small">LCP seluler</th><th class="num hide-small">Diperiksa</th></tr></thead>
        <tbody>{measured.map(site => {
          const latest = PERF_STRATEGIES.map(strategy => site.performance[strategy]).filter((run): run is ReportPerf => !!run)
            .sort((a, b) => b.at.localeCompare(a.at))[0]
          return <tr>
            <td>{site.name}</td>
            {PERF_STRATEGIES.map(strategy => <td class="num"><Score run={site.performance[strategy]} /></td>)}
            <td class="num hide-small">{showMs(site.performance.mobile?.lcp_ms ?? null)}</td>
            <td class="num hide-small">{latest ? format.format(new Date(latest.at)) : '-'}</td>
          </tr>
        })}</tbody>
      </table></div>
      <p class="small">Skor Google PageSpeed Insights (0 sampai 100) dari pemeriksaan terakhir sampai akhir periode. 90 ke atas baik, 50 sampai 89 perlu perbaikan.</p>
    </> : <p class="empty">Performa belum diperiksa pada periode ini.</p>}
  </section>
}

const Score = ({ run }: { run: ReportPerf | null }) => run?.score == null ? <>-</> : <span class={`score ${scoreLevel(run.score)}`}>{run.score}</span>
