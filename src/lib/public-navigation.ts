/** Content links are untrusted query/API values: never navigate to executable URL schemes. */
export function contentUrl(value: string | null | undefined, fallback = ""): string {
  if (!value) return fallback;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Preserve short-link attribution and amount when choosing another payment method. */
export function gateReturnUrl(link: string, linkId?: string | null, amount?: string): string {
  const params = new URLSearchParams();
  if (!linkId && link) params.set("link", link);
  if (amount) {
    params.set("amount", amount);
    params.set("method", "1");
  }
  const query = params.toString();
  return `${linkId ? `/l/${encodeURIComponent(linkId)}` : "/"}${query ? `?${query}` : ""}`;
}
