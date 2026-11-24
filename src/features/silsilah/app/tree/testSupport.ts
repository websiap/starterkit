// Tests run in workerd, which has no DOMParser. The exported-SVG tests only need three things from a parsed document:
// `querySelectorAll("[attr]")`, `querySelector('[attr="value"]')`, and `documentElement.textContent`.
// This reads them from the SVG text (attribute selectors only; tag and text content as the file writes them).
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
  if (name[0] === "#") return String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
  return ENTITIES[name] ?? match;
});

export interface SvgDocument {
  querySelectorAll(selector: string): readonly unknown[];
  querySelector(selector: string): unknown | null;
  documentElement: { textContent: string };
}

export function parseSvg(svg: string): SvgDocument {
  // attribute name -> value -> number of elements
  const index = new Map<string, Map<string, number>>();
  for (const tag of svg.matchAll(/<([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"]*")*)\s*\/?>/g)) {
    for (const attribute of tag[2].matchAll(/([\w:-]+)="([^"]*)"/g)) {
      const values = index.get(attribute[1]) ?? new Map<string, number>();
      const value = decode(attribute[2]);
      values.set(value, (values.get(value) ?? 0) + 1);
      index.set(attribute[1], values);
    }
  }
  const count = (selector: string) => {
    const match = /^\[([\w:-]+)(?:="([^"]*)")?\]$/.exec(selector);
    if (!match) throw new Error(`Unsupported selector: ${selector}`);
    const values = index.get(match[1]);
    if (!values) return 0;
    if (match[2] === undefined) return [...values.values()].reduce((sum, n) => sum + n, 0);
    return values.get(match[2]) ?? 0;
  };
  return {
    querySelectorAll: (selector) => Array.from({ length: count(selector) }, () => ({})),
    querySelector: (selector) => (count(selector) > 0 ? {} : null),
    documentElement: { textContent: decode(svg.replace(/<[^>]*>/g, "")) }
  };
}
