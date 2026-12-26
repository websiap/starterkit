// Which address a donation page may lead to. Anybody can write `/?link=...`, so an address from outside counts only when
// the site itself vouches for it; everything else behaves as if no link was given. Decided here, in the Durable Object:
// for the page, for the payment that stores the address, and for the status page that shows it again.
import { getSetting, putSetting } from './config';
import { type Link, getLink } from './links';
import type { TxRow } from './payments';
import { type Sql, UserError } from './sql';

/** What the browser needs to show a gate. `param` is the accepted `?link=`; `url` is empty when the site has no home address. */
export type GateTarget =
  | { state: 'open'; link: Pick<Link, 'id' | 'title'> | null; param: string | null; url: string }
  /** The material is archived. */
  | { state: 'closed' }
  | { state: 'missing' };

/** `www.contoh.id` and `contoh.id` are the same site. A port counts; a subdomain is another site. */
const hostKey = (host: string) => (/^www\.[^.]+\../.test(host) ? host.slice(4) : host);

/**
 * The host an http(s) address leads to, or null for an address that is not plainly written: browsers drop control
 * characters, read `\` as `/`, and ignore what stands before `@`, so an address that has them is refused as a whole.
 */
export function linkHost(value: string): string | null {
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  if (!authority || authority.includes('@') || /[\\\x00-\x1F\x7F]/.test(value)) return null;
  try {
    return hostKey(new URL(value).host);
  } catch {
    return null;
  }
}

// ---------- Hosts the admin allows ----------

const MAX_HOSTS = 50;

export function allowedHosts(sql: Sql): string[] {
  const raw = getSetting(sql, 'hosts');
  return raw ? (JSON.parse(raw) as string[]) : [];
}

/** One host per line. A pasted address counts as its host. */
export function checkHosts(x: unknown): string[] {
  if (typeof x !== 'string') throw new UserError('Format daftar situs tidak valid.');
  const hosts = new Set<string>();
  for (const line of x.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const address = /^https?:\/\//i.test(line) ? line : `https://${line}`;
    const host = linkHost(address) && new URL(address).host;
    if (!host || !/^([a-z0-9_-]+\.)+[a-z0-9-]+(:\d+)?$/.test(host)) throw new UserError(`"${line.slice(0, 100)}" bukan nama situs. Tulis seperti contoh.id, satu situs per baris.`);
    hosts.add(host);
  }
  if (hosts.size > MAX_HOSTS) throw new UserError(`Paling banyak ${MAX_HOSTS} situs.`);
  return [...hosts];
}

export function saveHosts(sql: Sql, input: unknown): string[] {
  const hosts = checkHosts(input);
  putSetting(sql, 'hosts', JSON.stringify(hosts));
  return hosts;
}

// ---------- Decisions ----------

const hostAllowed = (sql: Sql, value: string, homeUrl: string) => {
  const host = linkHost(value);
  return host !== null && (host === linkHost(homeUrl) || allowedHosts(sql).some((h) => hostKey(h) === host));
};

/** `value` when it may be opened: an active material's address, or an address on the home site or an allowed one. */
function allowedLink(sql: Sql, value: string, homeUrl: string): string | null {
  const v = value.trim();
  if (!v) return null;
  const materials = sql.exec<{ active: number }>('SELECT active FROM links WHERE url = ? ORDER BY active DESC LIMIT 1', v).toArray();
  // Archived closes the material's address too, also on an allowed site.
  if (materials[0]) return materials[0].active ? v : null;
  return hostAllowed(sql, v, homeUrl) ? v : null;
}

/** Where the gate of `/l/<linkId>` or of `/?link=<link>` leads. */
export function gateTarget(sql: Sql, homeUrl: string, from: { linkId?: string | null | undefined; link?: string | null | undefined }): GateTarget {
  if (from.linkId) {
    const link = getLink(sql, from.linkId);
    if (!link) return { state: 'missing' };
    return link.active ? { state: 'open', link: { id: link.id, title: link.title }, param: null, url: link.url } : { state: 'closed' };
  }
  const param = allowedLink(sql, from.link ?? '', homeUrl);
  return { state: 'open', link: null, param, url: param ?? homeUrl };
}

/**
 * The content a payment's status page offers. Checked again: versions before 0.1.1 stored any address. A paid payment
 * keeps its content after the material is archived; an unpaid one does not reveal it.
 */
export function contentOf(sql: Sql, t: TxRow, homeUrl: string): string {
  const link = t.link_id ? getLink(sql, t.link_id) : null;
  if (link) return link.active || t.status === 'paid' ? link.url : '';
  if (t.status === 'paid' && t.target_url && sql.exec('SELECT 1 FROM links WHERE url = ? LIMIT 1', t.target_url).toArray().length) return t.target_url;
  return allowedLink(sql, t.target_url, homeUrl) ?? homeUrl;
}
