/** @jsxImportSource react */
import { useLocation } from "react-router-dom";
import { AdminQuery } from "@/features/infaqlink/admin/queries";
import type { DashboardData } from "@/features/infaqlink/admin/ledger";
import type { Db } from "@/server/db";
type PageData = { dashboard: DashboardData; links: Awaited<ReturnType<Db["infaqlinkLinkReport"]>> };

export default function Page() {
  const { search } = useLocation();
  return <AdminQuery<PageData> url={"/api/admin/laporan" + search}>{data => <Content data={data} query={search} />}</AdminQuery>;
}
import { Download } from "lucide-react";
import { monthLabel, num, pct, rupiah } from "@/features/infaqlink/format";
import { parsePeriod, periodLabel, periodRange } from "@/features/infaqlink/period";
import { MonthlyChart } from "@/features/infaqlink/admin/MonthlyChart";
import { PeriodSelect } from "@/features/infaqlink/admin/PeriodSelect";
import { PrintButton } from "@/features/infaqlink/admin/PrintButton";
import { Empty, Kpi, PageBody, PageHeader, SectionCard } from "@/features/infaqlink/admin/ui";
import { Button } from "@/ui/components/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/ui/components/table";
import { wibDay } from "@/features/infaqlink/sql";

function Content({ data, query }: { data: PageData; query: string }) {
  const period = parsePeriod(new URLSearchParams(query).get("periode"));
  const range = periodRange(period);
  const { dashboard: d, links } = data;
  const months = [...d.monthly].reverse();
  const totals = d.summary;
  const exportQ = period === "semua" ? "" : `&periode=${period}`;

  return (
    <>
      <title>Laporan · Admin Infaq</title>
      <PageBody className="print:max-w-none print:p-0">
        <PageHeader
          title="Laporan infaq"
          description={`${periodLabel(period)} · hanya infaq berhasil, voucher tidak dihitung · dicetak ${wibDay(Date.now())}`}
          actions={
            <>
              <PeriodSelect value={period} />
              <PrintButton />
            </>
          }
        />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4">
          <Kpi label="Infaq berhasil" value={rupiah(totals.paidSum)} />
          <Kpi label="Jumlah transaksi" value={num(totals.paidCount)} />
          <Kpi label="Pembayaran dibuat" value={num(totals.attempts)} />
          <Kpi label="Konversi" value={pct(totals.conversion)} />
        </div>

        <SectionCard title="Grafik per bulan" className="print:break-inside-avoid">
          <MonthlyChart points={d.monthly} currentMonth={wibDay(Date.now()).slice(0, 7)} />
        </SectionCard>

        <SectionCard flush title="Rekap per bulan" action={<ExportButton href={`/api/admin/laporan/export?jenis=bulanan${exportQ}`} />}>
          {months.length === 0 ? (
            <Empty title="Belum ada data di periode ini" className="py-8" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bulan</TableHead>
                  <TableHead className="text-right">Infaq berhasil</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead className="text-right">Percobaan</TableHead>
                  <TableHead className="text-right">Konversi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {months.map((m) => (
                  <TableRow key={m.month}>
                    <TableCell className="whitespace-nowrap">{monthLabel(m.month, true)}</TableCell>
                    <TableCell className="text-right font-semibold">{rupiah(m.paidSum)}</TableCell>
                    <TableCell className="text-right">{num(m.paidCount)}</TableCell>
                    <TableCell className="text-right">{num(m.attempts)}</TableCell>
                    <TableCell className="text-right">{pct(m.attempts ? m.paidCount / m.attempts : null)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right">{rupiah(totals.paidSum)}</TableCell>
                  <TableCell className="text-right">{num(totals.paidCount)}</TableCell>
                  <TableCell className="text-right">{num(totals.attempts)}</TableCell>
                  <TableCell className="text-right">{pct(totals.conversion)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          )}
        </SectionCard>

        <SectionCard flush title="Per materi (teratas)" className="print:break-inside-avoid" action={<ExportButton href={`/api/admin/laporan/export?jenis=materi${exportQ}`} />}>
          {links.length === 0 ? (
            <Empty title="Belum ada infaq berhasil di periode ini" className="py-8" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Materi</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead className="text-right">Infaq berhasil</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {links.map((l) => (
                  <TableRow key={l.linkId ?? l.targetUrl}>
                    <TableCell className="max-w-md break-words">
                      {l.title || <span className="text-muted-foreground">{l.targetUrl ? l.targetUrl.replace(/^https?:\/\//, "") : "Tanpa materi"}</span>}
                    </TableCell>
                    <TableCell className="text-right">{num(l.paidCount)}</TableCell>
                    <TableCell className="text-right font-semibold">{rupiah(l.paidSum)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SectionCard>
      </PageBody>
    </>
  );
}

function ExportButton({ href }: { href: string }) {
  return (
    <Button asChild variant="outline" size="sm" className="print:hidden">
      <a href={href} download>
        <Download /> Ekspor CSV
      </a>
    </Button>
  );
}

