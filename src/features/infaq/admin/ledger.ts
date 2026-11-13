import type { Db } from "@/server/db";

export type DashboardData = Awaited<ReturnType<Db["dashboard"]>>;
export type TxList = Awaited<ReturnType<Db["listTransactions"]>>;
export type TxDetailData = NonNullable<Awaited<ReturnType<Db["transaction"]>>>;
export type LinkList = Awaited<ReturnType<Db["adminListLinks"]>>;
export type AdminSettingsData = Awaited<ReturnType<Db["infaqSettings"]>>;
