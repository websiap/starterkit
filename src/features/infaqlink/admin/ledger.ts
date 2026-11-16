import type { Db } from "@/server/db";

export type DashboardData = Awaited<ReturnType<Db["infaqlinkDashboard"]>>;
export type TxList = Awaited<ReturnType<Db["infaqlinkListTransactions"]>>;
export type TxDetailData = NonNullable<Awaited<ReturnType<Db["infaqlinkTransaction"]>>>;
export type LinkList = Awaited<ReturnType<Db["infaqlinkAdminListLinks"]>>;
export type AdminSettingsData = Awaited<ReturnType<Db["infaqlinkInfaqSettings"]>>;
