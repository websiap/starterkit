// What the AI writes, as the plain text a customer reads. The prompt asks for it; models slip into Markdown all the same.
// The one place for it: every reply of the AI goes through here before it is stored, shown, or split (agent.ts, the
// follow-up, the suggestion, Uji Bot). Texts written by the owner or the team never do.

/** An address keeps every character, except the `**` that closes a bold text around it. */
const ADDRESS = /(?:https?:\/\/|www\.|wa\.me\/)(?:(?!\*\*)[^\s<>`\uE000\uE001])+/gi
/** A Markdown link or picture: `[text](address "title")`. Brackets around something else stay: `[promo](s/d 5 Jan)`. */
const LINK = /(!?)\[([^\]\n]*)\]\(\s*<?((?:https?:\/\/|mailto:|tel:|www\.|wa\.me\/)(?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s+"[^"\n]*")?\s*\)/gi

/**
 * Takes out **bold**, __bold__, # headings, `code`, and [text](address). Leaves what means something else: `2*3`, `5 ** 2`,
 * codes like `AB**12**C` and `SKU__XL__2`, `**syarat berlaku`, "- " lists, and WhatsApp's own *bold*, _italic_, and ~strike~.
 */
export function plainReply(text: string): string {
  // Code and addresses are set aside, so that nothing below changes them.
  const kept: string[] = []
  const keep = (part: string) => `\uE000${kept.push(part) - 1}\uE001`

  let out = text
    .replace(/[\uE000\uE001]/g, '')
    .replace(/^[ \t]*```[^\n`]*\n([\s\S]*?)\n?[ \t]*```[ \t]*$/gm, (_, code: string) => keep(code))
    .replace(/```([^\n`]+)```/g, (_, code: string) => keep(code.trim()))
    .replace(/^[ \t]*```[^\n`]*$\n?/gm, '')
    .replace(/`([^`\n]+)`/g, (_, code: string) => keep(code))
    .replace(LINK, (_, mark: string, label: string, address: string, at: number, all: string) => {
      const target = address.replace(/^(?:mailto|tel):/i, '')
      const name = label.replace(/\*\*|__/g, '').trim()
      const shout = mark && at > 0 && /\S/.test(all[at - 1]!) ? '!' : ''
      return `${shout}${!name || name === target || name === address ? '' : `${name}: `}${keep(target)}`
    })
    .replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/gi, (_, address: string) => keep(address.replace(/^mailto:/i, '')))
    .replace(ADDRESS, (address, at: number, all: string) => {
      const closing = address.endsWith('__') && all.slice(0, at).endsWith('__') ? '__' : ''
      return keep(closing ? address.slice(0, -2) : address) + closing
    })
    .replace(/^ {0,3}#{1,6}[ \t]+(\S.*?)(?:[ \t]+#+)?[ \t]*$/gm, '$1')

  out = out
    .replace(/(?<!\*)(\*{2,3})(?=[^\s*])([^\n]*?[^\s*])\1(?!\*)/g, (all, _, inner: string, at: number, whole: string) =>
      partOfWord(whole.slice(Math.max(0, at - 3), at)) ? all : inner)
    .replace(/(?<![\p{L}\p{N}_])__(?=[^\s_])([^\n]*?[^\s_])__(?![\p{L}\p{N}_])/gu, '$1')

  return out.replace(/\uE000(\d+)\uE001/g, (_, index: string) => kept[Number(index)]!).trim()
}

/** `2**3**4` and `AB**12**`, but not `Rp**10.000**`, which models do write. */
const partOfWord = (before: string) => /[\p{L}\p{N}]$/u.test(before) && !/(?<![\p{L}\p{N}])Rp$/iu.test(before)
