/** @jsxImportSource react */
// Color classes for labels and rooms. A .tsx file so Tailwind sees the class names (it scans app/**/*.tsx only).
import type { LabelColor } from '../contract-tasks'

export const LABEL_STYLES: Record<LabelColor, string> = {
  gray: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100',
  red: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  orange: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  yellow: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  teal: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
  blue: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
  purple: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
}
export const LABEL_COLOR_NAMES: Record<LabelColor, string> = {
  gray: 'Abu-abu', red: 'Merah', orange: 'Oranye', yellow: 'Kuning', green: 'Hijau', teal: 'Toska', blue: 'Biru', purple: 'Ungu',
}

/** A room's tile color (Semua ruang, the room header). */
export const ROOM_STYLES: Record<string, string> = {
  green: 'bg-emerald-600 text-white', blue: 'bg-sky-600 text-white', purple: 'bg-violet-600 text-white', orange: 'bg-orange-500 text-white',
  red: 'bg-rose-600 text-white', teal: 'bg-teal-600 text-white', yellow: 'bg-amber-500 text-white', gray: 'bg-zinc-600 text-white',
}
