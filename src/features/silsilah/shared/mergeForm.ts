/**
 * Three-way merge of a form after someone else saved the same record first. `base` is what the form opened with, `mine`
 * what it holds now, `theirs` what is stored now. A field the user did not touch takes their value; a field the user
 * changed stays. `clashes` lists the fields both changed to different values. Fields in one of the `groups` belong
 * together (a date and its precision) and move as one.
 */
export function mergeForm<T extends Record<string, unknown>>(base: T, mine: T, theirs: T, groups: (keyof T)[][] = []): { values: T; clashes: (keyof T)[][] } {
  const grouped = new Set(groups.flat())
  const all = [...groups, ...Object.keys(theirs).filter((key) => !grouped.has(key)).map((key) => [key as keyof T])]
  const values = { ...mine }
  const clashes: (keyof T)[][] = []
  for (const keys of all) {
    if (!keys.some((key) => mine[key] !== base[key])) {
      for (const key of keys) values[key] = theirs[key]
    } else if (keys.some((key) => theirs[key] !== base[key]) && keys.some((key) => theirs[key] !== mine[key])) {
      clashes.push(keys)
    }
  }
  return { values, clashes }
}
