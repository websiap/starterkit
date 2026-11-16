/** @jsxImportSource react */
import { useLocation } from "react-router-dom";
import { AdminQuery } from "@/features/infaqlink/admin/queries";
import type { Db } from "@/server/db";
type PageData = Awaited<ReturnType<Db["infaqlinkListAudit"]>>;

export default function Page() {
  const { search } = useLocation();
  return <AdminQuery<PageData> url={"/api/admin/audit" + search}>{data => <Content data={data} query={search} />}</AdminQuery>;
}
import { TableFrame, TablePager } from "@/features/infaqlink/admin/DataTable";
import { PAGE_SIZE } from "@/features/infaqlink/filters";
import { dateTime, EVENT_LABEL, num } from "@/features/infaqlink/format";
import { Empty, PageBody, PageHeader } from "@/features/infaqlink/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ui/components/table";

const PAGE = PAGE_SIZE;

function Content({ data, query }: { data: PageData; query: string }) {
  const hal = Math.max(parseInt(new URLSearchParams(query).get("hal") ?? "1", 10) || 1, 1);
  const log = data;
  return (
    <>
      <title>Audit log · Admin Infaq</title>
      <PageBody>
        <PageHeader title="Audit log" description={`${num(log.total)} catatan · siapa melakukan apa dan kapan (WIB)`} />
        {log.data.length === 0 ? (
          <Empty title="Belum ada catatan" />
        ) : (
          <>
            <TableFrame>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Admin</TableHead>
                    <TableHead>Kejadian</TableHead>
                    <TableHead>Detail</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {log.data.map((e) => (
                    <TableRow key={e.id} className="align-top">
                      <TableCell className="whitespace-nowrap">{dateTime(e.at)}</TableCell>
                      <TableCell className="whitespace-nowrap">{e.admin_name ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className={e.event.includes("failed") || e.event.includes("locked") ? "font-semibold text-destructive" : ""}>
                          {EVENT_LABEL[e.event] ?? e.event}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-md break-words text-muted-foreground">{e.detail || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
            <TablePager page={hal} total={log.total} pageSize={PAGE} path="/admin/audit" />
          </>
        )}
      </PageBody>
    </>
  );
}

