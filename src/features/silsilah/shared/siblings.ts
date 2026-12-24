// "Brother" and "sister" mean the same parents. Shared by the server (which writes the links) and the dialog (which says
// what will happen).
import type { FamilyRelationship, Person } from './types'

export const biologicalParentsOf = (relationships: readonly FamilyRelationship[], personId: string): string[] =>
  relationships.filter((edge) => edge.kind === 'parent' && edge.subtype === 'biologicalParent' && edge.toPersonId === personId).map((edge) => edge.fromPersonId)

/**
 * The parent links that make two people brothers or sisters, given each one's biological parents. Null when neither has
 * one recorded, or each has a parent the other lacks: then the two are linked to each other directly instead.
 * `toFirst` and `toSecond` are the parents each still lacks; both empty means they already share all of them.
 */
export function siblingParentLinks(first: readonly string[], second: readonly string[]): { toFirst: string[]; toSecond: string[] } | null {
  const toFirst = second.filter((id) => !first.includes(id))
  const toSecond = first.filter((id) => !second.includes(id))
  if ((!first.length && !second.length) || (toFirst.length && toSecond.length)) return null
  return { toFirst, toSecond }
}

/** Everyone who is a brother or sister of `personId`: a shared parent, or a sibling link of their own. */
export function siblingIds(relationships: readonly FamilyRelationship[], personId: string): Set<string> {
  const parents = new Set(relationships.filter((edge) => edge.kind === 'parent' && edge.toPersonId === personId).map((edge) => edge.fromPersonId))
  const found = new Set<string>()
  for (const edge of relationships) {
    if (edge.kind === 'parent' && parents.has(edge.fromPersonId)) found.add(edge.toPersonId)
    if (edge.kind === 'sibling' && edge.fromPersonId === personId) found.add(edge.toPersonId)
    if (edge.kind === 'sibling' && edge.toPersonId === personId) found.add(edge.fromPersonId)
  }
  found.delete(personId)
  return found
}

/**
 * Brothers and sisters of `personId` who have no biological father (or mother) recorded: when one is added to
 * `personId`, it is usually theirs too.
 */
export function siblingsWithoutParent(people: readonly Person[], relationships: readonly FamilyRelationship[], personId: string, gender: 'male' | 'female'): Person[] {
  const byId = new Map(people.map((person) => [person.id, person]))
  const mine = biologicalParentsOf(relationships, personId)
  const direct = new Set(relationships.filter((edge) => edge.kind === 'sibling' && edge.subtype === 'sibling' && (edge.fromPersonId === personId || edge.toPersonId === personId))
    .map((edge) => (edge.fromPersonId === personId ? edge.toPersonId : edge.fromPersonId)))
  return [...siblingIds(relationships, personId)].flatMap((id) => {
    const sibling = byId.get(id)
    if (!sibling) return []
    const theirs = biologicalParentsOf(relationships, id)
    const full = direct.has(id) || theirs.some((parent) => mine.includes(parent))
    return full && !theirs.some((parent) => byId.get(parent)?.gender === gender) ? [sibling] : []
  })
}
