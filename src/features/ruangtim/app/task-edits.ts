import type { Board, BoardList, CardDetail, CardSummary, ChecklistItem, MyWork } from '../contract-tasks'
import { placeAt, spaced } from '../positions'

export type Fields = Partial<Pick<CardSummary, 'startAt' | 'dueAt' | 'labels' | 'members'>>
export type ItemFields = Partial<Pick<ChecklistItem, 'startAt' | 'dueAt' | 'members' | 'completed'>>
export type Edit = { card: CardSummary } & (
  | { kind: 'fields'; fields: Fields }
  | { kind: 'item'; id: number; fields: ItemFields }
  | { kind: 'move'; list: BoardList; index: number | null }
  | { kind: 'archive'; archived: boolean; at: number }
)

/** Always rebase on the last read. A count delta alone cannot tell whether a socket already included a tick. */
export function projectDetail(card: CardDetail, edit: Edit): CardDetail {
  if (card.id !== edit.card.id || card.roomId !== edit.card.roomId) return card
  switch (edit.kind) {
    case 'fields': return { ...card, ...edit.fields }
    case 'archive': return { ...card, archived: edit.archived }
    case 'move': return { ...card, listId: edit.list.id, listName: edit.list.name, completeType: edit.list.completeType }
    case 'item': {
      let delta = 0
      const checklists = card.checklists.map(list => {
        const index = list.items.findIndex(item => item.id === edit.id)
        if (index < 0) return list
        const items = list.items.slice()
        const item = items[index]!
        items[index] = { ...item, ...edit.fields }
        delta = Number(items[index].completed) - Number(item.completed)
        return { ...list, items, completed: list.completed + delta }
      })
      return { ...card, checklists, checklist: { ...card.checklist, completed: card.checklist.completed + delta } }
    }
  }
}

export function projectBoard(board: Board, edit: Edit, detail?: CardDetail): Board {
  const card = board.cards.find(c => c.id === edit.card.id)
  if (edit.kind === 'archive' && edit.archived) return { ...board, cards: board.cards.filter(c => c !== card) }
  if (!card && edit.kind !== 'archive') return board
  if (edit.kind === 'move' || edit.kind === 'archive') {
    const list = board.lists.find(l => l.id === (edit.kind === 'move' ? edit.list.id : edit.card.listId))
    if (!list || (edit.kind === 'archive' && card)) return board
    const others = board.cards.filter(c => c !== card)
    const siblings = others.filter(c => c.listId === list.id)
    const { position, renumber } = placeAt(siblings.map(c => c.position), edit.kind === 'move' ? edit.index ?? siblings.length : siblings.length)
    if (renumber) {
      const positions = spaced(siblings.length)
      let i = 0
      for (const [at, row] of others.entries()) if (row.listId === list.id) others[at] = { ...row, position: positions[i++]! }
    }
    const row = card ?? edit.card
    others.push({ ...row, position, listId: list.id, completeType: list.completeType })
    return { ...board, cards: others.sort((a, b) => a.position - b.position || a.id - b.id) }
  }
  if (edit.kind === 'item' && (edit.fields.completed === undefined || !detail)) return board
  const fields = edit.kind === 'fields' ? edit.fields : { checklist: detail!.checklist }
  return { ...board, cards: board.cards.map(c => c === card ? { ...c, ...fields } : c) }
}

/** My work contains only open assignments; checklist membership is independent of the card's membership. */
export function projectWork(work: MyWork, edit: Edit, me: number, board?: Board, detail?: CardDetail): MyWork {
  const id = edit.card.id
  const existing = work.cards.find(c => c.id === id)
  const card = detail ?? board?.cards.find(c => c.id === id)
  if (!card && edit.kind !== 'archive') return work
  const cards = work.cards.filter(c => c.id !== id)
  const items = work.items.filter(i => i.cardId !== id)
  if (!card || card.completeType !== 'todo' || detail?.archived || (edit.kind === 'archive' && edit.archived)) return { cards, items }
  const list = board?.lists.find(l => l.id === card.listId)
  const roomName = detail?.roomName ?? existing?.roomName
  if (card.members.includes(me) && roomName) {
    cards.push({ ...card, roomName, listName: list?.name ?? detail?.listName ?? existing!.listName,
      labelList: board?.labels.filter(l => card.labels.includes(l.id)) ?? existing?.labelList ?? [],
      started: list && board ? board.lists.some(l => l.completeType === 'todo' && l.position < list.position) : existing?.started ?? false })
  }
  if (!detail) return { cards, items: work.items }
  for (const list of detail.checklists) for (const item of list.items) {
    if (!item.completed && item.members.includes(me)) items.push({ id: item.id, cardId: id, cardName: card.name, roomId: card.roomId,
      roomName: detail.roomName, name: item.name, dueAt: item.dueAt, startAt: item.startAt })
  }
  return { cards, items }
}
