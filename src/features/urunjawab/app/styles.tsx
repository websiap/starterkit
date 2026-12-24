// Looks the public pages (server JSX) and the app's pages (React) share, as class names: from the approved prototypes.
// A .tsx file in `app/`, where Tailwind looks for the app's classes (src/ui/style.css); site/site.css looks here too.

/** Rendered Markdown. */
export const PROSE = 'space-y-3 text-[0.95rem] leading-relaxed break-words [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.85em] [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:text-sm [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left'
/** A quiet action under a post, or a toolbar button. */
export const ACTION = 'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:bg-accent aria-pressed:text-accent-foreground [&_svg]:size-3.5'
/** The same for a button that is only an icon. */
export const ICON_ACTION = 'inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-3.5'
export const EMPTY = 'rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground'
export const TAG = 'inline-flex items-center rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground'
export const LINK = 'text-primary underline underline-offset-2'
export const CARD_LIST = 'max-w-3xl divide-y overflow-hidden rounded-xl border bg-card'
/** What a new account reads above a form. */
export const REVIEW_NOTE = 'Tulisan pertamamu ditinjau moderator sebelum tayang. Setelah satu disetujui, tulisan berikutnya langsung tayang.'
