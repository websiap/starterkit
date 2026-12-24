// A small reader for the XML inside Office files. It runs where there is no DOM (the tests), and knows only what those files use.
export type Node = { name: string; attrs: Record<string, string>; children: (Node | string)[] }

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const plain = (text: string) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => name ? NAMED[name] ?? all : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)))
/** Names keep their prefix (`w:p`), as Office always writes the same ones. */
export function parseXml(xml: string): Node {
  const root: Node = { name: '', attrs: {}, children: [] }, open = [root]
  for (const [, text, tag] of xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, '').matchAll(/([^<]+)|<((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
    const here = open.at(-1)!
    if (text !== undefined) { here.children.push(plain(text)); continue }
    if (tag!.startsWith('/')) { if (open.length > 1) open.pop(); continue }
    if (tag!.startsWith('!')) continue
    const node: Node = { name: /^[^\s/]+/.exec(tag!)?.[0] ?? '', attrs: Object.fromEntries([...tag!.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, key, a, b]) => [key!, plain(a ?? b ?? '')])), children: [] }
    here.children.push(node)
    if (!tag!.endsWith('/')) open.push(node)
  }
  return root
}
export const nodesOf = (node: Node) => node.children.filter((child): child is Node => typeof child !== 'string')
export const child = (node: Node | undefined, name: string) => node && nodesOf(node).find(other => other.name === name)
export function* all(node: Node, name: string): Generator<Node> { for (const other of nodesOf(node)) { if (other.name === name) yield other; yield* all(other, name) } }
export const textIn = (node: Node): string => node.children.map(part => typeof part === 'string' ? part : textIn(part)).join('')
