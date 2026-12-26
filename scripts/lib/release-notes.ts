// Reads a project's release notes, `src/project/release-notes.md`: one section per version, newest first. Used by
// `scripts/release.ts` (the `notes` of release.json) and `scripts/tag-release.ts`. No Node or Bun APIs, so tests can import it.
//
//   Text before the first heading is for the writer and is ignored.
//
//   ## 0.3.1
//   An optional intro line.
//   - What changed, in plain Indonesian text (never HTML or rendered Markdown).

export const RELEASE_NOTES_FILE = 'src/project/release-notes.md'
export const RELEASE_NOTES_MAX = 2000
/** A project with this file is an app of the installer catalog, which shows the notes of each version. */
export const INSTALLER_FILE = 'src/project/installer.json'

const HEADING = /^##(?!#)(.*)$/
const VERSION = /^\d+\.\d+\.\d+$/

/**
 * The trimmed text of `version`'s section, or null when it is missing or empty. Throws for a mistake: a `## ` heading
 * that is not a version or comes twice (anywhere in the file), or a text for `version` that is too long.
 */
export function releaseNotes(text: string, version: string): string | null {
  const sections = new Map<string, string[]>()
  let current: string[] | undefined
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    const heading = HEADING.exec(line)
    if (!heading) { current?.push(line); return }
    const name = heading[1]!.trim()
    const bad = (message: string): never => { throw new Error(`${RELEASE_NOTES_FILE} line ${index + 1}: ${message}`) }
    if (!VERSION.test(name)) bad(`the heading "${line.trim()}" is not a version. Write it as "## MAJOR.MINOR.PATCH".`)
    if (sections.has(name)) bad(`version ${name} has a section already. Keep one.`)
    sections.set(name, current = [])
  })
  const notes = sections.get(version)?.join('\n').trim() || null
  if (notes && notes.length > RELEASE_NOTES_MAX) {
    throw new Error(`${RELEASE_NOTES_FILE}: the text of ${version} has ${notes.length} characters, at most ${RELEASE_NOTES_MAX} are allowed.`)
  }
  return notes
}

/**
 * The notes to release `version` with. An app of the catalog must have them: throws when they are missing or empty.
 * Another project may have none (null). `read` gives a file of the commit to release, or null when it does not exist.
 */
export function notesToRelease(read: (path: string) => string | null, version: string): string | null {
  const notes = releaseNotes(read(RELEASE_NOTES_FILE) ?? '', version)
  if (!notes && read(INSTALLER_FILE) !== null) throw new Error(missingNotes(version))
  return notes
}

export const missingNotes = (version: string) =>
  `No release notes for ${version}: add a section "## ${version}" with what changed to ${RELEASE_NOTES_FILE} and commit it.`
