import type { InfaqlinkDb } from "@/server/db";

export type DashboardData = Awaited<ReturnType<InfaqlinkDb["dashboard"]>>;
export type TxList = Awaited<ReturnType<InfaqlinkDb["listTransactions"]>>;
export type TxDetailData = NonNullable<Awaited<ReturnType<InfaqlinkDb["transaction"]>>>;
export type LinkList = Awaited<ReturnType<InfaqlinkDb["adminListLinks"]>>;
export type AdminSettingsData = Awaited<ReturnType<InfaqlinkDb["infaqSettings"]>>;
