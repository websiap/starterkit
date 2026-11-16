import type { BrandSeed } from '../../src/features/infaqlink/brand';

export type SiteConfig = {
  worker: string;
  instansi: string;
  domain?: string | undefined;
  account_id?: string | undefined;
  /** Brand awal; jadi variabel BRAND di Worker. Admin bisa menimpanya kemudian. */
  brand?: BrandSeed | undefined;
};

export type DeployOptions = {
  site?: string | undefined;
  dryRun?: boolean | undefined;
  yes?: boolean | undefined;
  sitesDir?: string | undefined;
  distServerDir?: string | undefined;
  deployDir?: string | undefined;
  /** Token yang baru diketik di wizard dan belum disimpan; hanya hidup di memori. */
  token?: string | undefined;
  accountId?: string | undefined;
};

export type SavedAccount = { accountId: string; token: string };
export type CloudflareAccount = { id: string; name: string };
export type CloudflareZone = { id: string; name: string; status: string; account: { id: string; name: string } };
