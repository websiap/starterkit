/** @jsxImportSource react */
import { useLocation } from "react-router-dom";
import { AdminQuery } from "@/features/infaqlink/admin/queries";
import type { DashboardData } from "@/features/infaqlink/admin/ledger";
type PageData = DashboardData;

/** Ringkasan infaq: Beranda at /app and /admin (the areas are combined). Links to /admin pages are plain links, because /app is another bundle. */
export default function Page() {
  const { search } = useLocation();
  return <AdminQuery<PageData> url={"/api/admin/dashboard" + search} refresh>{data => <Content data={data} query={search} />}</AdminQuery>;
}
import { dateTime, num, pct, rupiah } from "@/features/infaqlink/format";
import { parsePeriod, periodLabel, periodRange } from "@/features/infaqlink/period";
import { BrandNotice } from "@/features/infaqlink/admin/BrandNotice";
import { MonthlyChart } from "@/features/infaqlink/admin/MonthlyChart";
import { PeriodSelect } from "@/features/infaqlink/admin/PeriodSelect";
import { FlowBadge, Kpi, Meter, PageBody, PageHeader, SectionCard, StatusBadge } from "@/features/infaqlink/admin/ui";
import { wibDay } from "@/features/infaqlink/sql";

const txHref = (id: string) => `/admin/transaksi?id=${encodeURIComponent(id)}`;

function Content({ data, query }: { data: PageData; query: string }) {
  const period = parsePeriod(new URLSearchParams(query).get("periode"));
  const d = data;
  const s = d.summary;
  const methods = d.methods.filter((m) => m.flow !== "voucher");
  const amountsMax = Math.max(0, ...d.amounts.map((a) => a.count));
  const topMax = Math.max(0, ...d.topLinks.map((l) => l.paidSum));
  const amountsTotal = d.amounts.reduce((a, b) => a + b.count, 0);

  return (
    <>
      <title>Beranda · Admin Infaq</title>
      <PageBody>
        <PageHeader
          title="Ringkasan infaq"
          description={`${periodLabel(period)} · voucher tidak dihitung · diperbarui otomatis tiap 30 detik`}
          actions={<PeriodSelect value={period} />}
        />
        <BrandNotice todo={d.todo} linked />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Total infaq" value={rupiah(s.paidSum)} hint={`${num(s.paidCount)} transaksi berhasil`} />
          <Kpi label="Konversi" value={pct(s.conversion)} hint={`dari ${num(s.attempts)} pembayaran dibuat`} />
          <Kpi label="Rata-rata infaq" value={rupiah(s.avgPaid)} hint={`median ${rupiah(s.medianPaid)}`} />
          <Kpi label="Hari ini" value={rupiah(d.today.paidSum)} hint={`${num(d.today.paidCount)} berhasil dari ${num(d.today.attempts)} dibuat`} />
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <SectionCard
            title="Infaq berhasil per bulan"
            action={
              <a href="/admin/laporan" className="text-xs font-semibold text-primary hover:underline">
                Buka laporan →
              </a>
            }
          >
            <MonthlyChart points={d.monthly} currentMonth={wibDay(Date.now()).slice(0, 7)} />
          </SectionCard>

          <div className="grid content-start gap-4">
            <SectionCard title="Metode pembayaran">
              {methods.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada data.</p>
              ) : (
                <div className="grid gap-2">
                  {methods.map((m) => (
                    <Meter
                      key={m.flow}
                      label={m.flow === "qris" ? "QRIS" : "POP"}
                      value={m.attempts ? m.paidCount / m.attempts : 0}
                      max={1}
                      right={pct(m.attempts ? m.paidCount / m.attempts : null, 0)}
                      color={m.flow === "qris" ? undefined : "#0caff3"}
                    />
                  ))}
                  <p className="text-xs text-muted-foreground">
                    Konversi per metode.{" "}
                    {methods.map((m) => `${m.flow === "qris" ? "QRIS" : "POP"} ${rupiah(m.paidSum)} dari ${num(m.attempts)} dibuat`).join(" · ")}.
                  </p>
                </div>
              )}
            </SectionCard>
            <SectionCard title="Nominal yang dipilih">
              {d.amounts.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada data.</p>
              ) : (
                <div className="grid gap-2">
                  {d.amounts.slice(0, 6).map((a) => (
                    <Meter key={a.amount} label={rupiah(a.amount)} value={a.count} max={amountsMax} right={`${num(a.count)} · ${pct(a.count / amountsTotal, 0)}`} />
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <SectionCard
            title="Materi dengan infaq terbanyak"
            action={
              <a href="/admin/materi" className="text-xs font-semibold text-primary hover:underline">
                Semua materi →
              </a>
            }
          >
            {d.topLinks.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada infaq berhasil di periode ini.</p>
            ) : (
              <ol className="grid grid-cols-1">
                {d.topLinks.map((l) => (
                  <li key={l.linkId ?? l.targetUrl} className="flex items-center gap-3 border-b py-2 last:border-b-0">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold" title={l.title || l.targetUrl}>
                        {l.title || (l.targetUrl ? l.targetUrl.replace(/^https?:\/\//, "") : "Tanpa materi")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {num(l.paidCount)} infaq berhasil{!l.linkId && " · belum terdaftar sebagai materi"}
                      </p>
                    </div>
                    <span className="hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted sm:block" aria-hidden>
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${topMax ? (l.paidSum / topMax) * 100 : 0}%` }} />
                    </span>
                    <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums">{rupiah(l.paidSum)}</span>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>

          <SectionCard
            title="Transaksi terbaru"
            action={
              <a href="/admin/transaksi" className="text-xs font-semibold text-primary hover:underline">
                Semua transaksi →
              </a>
            }
          >
            {d.recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada transaksi.</p>
            ) : (
              <ul className="grid grid-cols-1">
                {d.recent.map((t) => (
                  <li key={t.id} className="border-b last:border-b-0">
                    <a href={txHref(t.id)} className="flex items-center gap-3 py-2 hover:bg-secondary/60 max-md:min-h-11">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold tabular-nums">
                          {rupiah(t.amount)} <span className="font-normal text-muted-foreground">· {dateTime(t.created_at, false)}</span>
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{t.link_title || t.target_url || "Tanpa materi"}</p>
                      </div>
                      <FlowBadge flow={t.flow} />
                      <StatusBadge status={t.status} />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        {d.views.views > 0 && (
          <p className="text-xs text-muted-foreground">
            Kunjungan gate di periode ini: {num(d.views.views)} (dihitung sejak {d.views.since}).
          </p>
        )}
      </PageBody>
    </>
  );
}

