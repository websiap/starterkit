import { v1 } from '@/features/sheetapi/auth'
import { matchCondition, parseSearchValue, rowsToObjects } from '@/features/sheetapi/helpers'
import { getAllData, pageRows, resolveSheetName } from '@/features/sheetapi/sheets'

const reserved = ['sheet', 'casesensitive', 'limit', 'offset', 'cast_numbers', 'sort_by', 'sort_order', 'single_object', 'key']

export function search(or: boolean) {
  return v1(async (c, google, query) => {
    const id = c.req.param('id')!
    const sheet = await resolveSheetName(google, id, query.get('sheet'))
    const { headerRow, rows } = await getAllData(google, id, sheet)
    const sensitive = query.get('casesensitive') === 'true'
    const conditions = [...query].filter(([key]) => !reserved.includes(key)).map(([key, value]) => ({ column: key.replace('[]', ''), condition: parseSearchValue(value, sensitive) }))
    const data = rowsToObjects(headerRow, rows, query.get('cast_numbers')?.split(',')).filter(row => {
      const matches = ({ column, condition }: typeof conditions[number]) => matchCondition(row[column], condition, sensitive)
      return or ? conditions.some(matches) : conditions.every(matches)
    })
    return c.json(pageRows(data, query))
  })
}

export const GET = search(false)
