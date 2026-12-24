/** Time left as `12:05` or `1:12:05`. Its own file: the exam page and the staff app both use it, and share nothing else. */
const pad = (n: number) => String(n).padStart(2, '0')
export function countdown(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000)), hours = Math.floor(s / 3600)
  return `${hours ? `${hours}:` : ''}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
}
