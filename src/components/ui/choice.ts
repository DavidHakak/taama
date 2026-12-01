// כפתורי בחירה (סטטוס, אמצעי תשלום, תנאי תשלום, סינונים ולשוניות): ניגודיות גבוהה ובלי
// צהוב. הנבחר מלא בלבן, והשאר אפור כהה עם מסגרת שרואים על הרקע השחור.

export const CHOICE_SELECTED = 'bg-zinc-100 text-zinc-950 border-zinc-100 shadow-sm'
export const CHOICE_IDLE =
  'bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800 hover:text-white'

export function choiceClass(selected: boolean, size: 'sm' | 'md' = 'md'): string {
  return [
    'inline-flex items-center justify-center gap-1.5 rounded-xl border font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
    size === 'sm' ? 'px-3 py-2 text-[13px]' : 'px-4 py-2.5 text-sm',
    selected ? CHOICE_SELECTED : CHOICE_IDLE,
  ].join(' ')
}

/** לשונית בתוך מתג לשוניות */
export function tabClass(active: boolean): string {
  return `px-4 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer ${
    active ? 'bg-zinc-100 text-zinc-950 shadow-md' : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
  }`
}

/** כפתור פעולה ראשי (רשום תשלום, שמור) — לבן מלא */
export const PRIMARY_BUTTON =
  'inline-flex items-center justify-center gap-2 bg-zinc-100 hover:bg-white text-zinc-950 font-bold rounded-xl shadow-lg shadow-black/40 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50'
