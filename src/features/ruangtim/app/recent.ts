/**
 * The order of "Terakhir dibuka" in the sidebar. `latest` (most recent first) decides which rooms are listed; a room
 * already in `shown` keeps its place, so the list does not move under the pointer when one is clicked. A room opened
 * from elsewhere enters at the top; an older one that fills a free place goes to the bottom.
 */
export function steadyOrder(shown: number[], latest: number[], max: number): number[] {
  const listed = latest.slice(0, max)
  const kept = shown.filter(id => listed.includes(id))
  const firstKept = listed.findIndex(id => kept.includes(id))
  if (firstKept === -1) return listed
  return [...listed.slice(0, firstKept), ...kept, ...listed.slice(firstKept).filter(id => !kept.includes(id))]
}
