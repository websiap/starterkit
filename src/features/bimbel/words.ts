// An amount of rupiah in Indonesian words ("terbilang"), for receipts. Pure; used by the server and the browser.

const UNITS = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas']

function below1000(n: number): string {
  if (n < 12) return UNITS[n]!
  if (n < 20) return `${UNITS[n - 10]} belas`
  if (n < 100) return `${UNITS[Math.floor(n / 10)]} puluh${n % 10 ? ` ${UNITS[n % 10]}` : ''}`
  if (n < 200) return `seratus${n % 100 ? ` ${below1000(n % 100)}` : ''}`
  return `${UNITS[Math.floor(n / 100)]} ratus${n % 100 ? ` ${below1000(n % 100)}` : ''}`
}

export function terbilang(amount: number): string {
  if (!Number.isSafeInteger(amount) || amount < 0) return ''
  if (amount === 0) return 'nol'
  const scales: [number, string][] = [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta'], [1e3, 'ribu']]
  let rest = amount
  const parts: string[] = []
  for (const [size, name] of scales) {
    const chunk = Math.floor(rest / size)
    rest -= chunk * size
    if (!chunk) continue
    parts.push(size === 1e3 && chunk === 1 ? 'seribu' : `${below1000(chunk)} ${name}`)
  }
  if (rest) parts.push(below1000(rest))
  return parts.join(' ')
}

/** "Seratus ribu rupiah", capitalised. */
export function rupiahInWords(amount: number): string {
  const words = `${terbilang(amount)} rupiah`
  return words.charAt(0).toUpperCase() + words.slice(1)
}
