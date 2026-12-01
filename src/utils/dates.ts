// The one place dates are formatted for display: always dd/mm/yy.

/** Timestamps read as they do in Israel, on the UTC server and in any browser alike. */
const TIME_ZONE = 'Asia/Jerusalem'

// en-GB is what gives slashes: he-IL separates with dots
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
})

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const weekdayFormat = new Intl.DateTimeFormat('he-IL', {
  timeZone: TIME_ZONE,
  weekday: 'long',
})

/** Renders a valid date, and an empty string for a value that isn't one. */
function withDate(value: string | Date, render: (date: Date) => string): string {
  // A `YYYY-MM-DD` column is a calendar day, not a moment. Noon UTC falls on that
  // same day in Israel, so the day can't drift.
  const isDateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  const date = new Date(isDateOnly ? `${value}T12:00:00Z` : value)
  return Number.isNaN(date.getTime()) ? '' : render(date)
}

/** dd/mm/yy */
export function formatDate(value: string | Date): string {
  return withDate(value, (date) => dateFormat.format(date))
}

/** dd/mm/yy HH:mm */
export function formatDateTime(value: string | Date): string {
  return withDate(value, (date) => `${dateFormat.format(date)} ${timeFormat.format(date)}`)
}

/** יום רביעי, dd/mm/yy */
export function formatDateWithWeekday(value: string | Date): string {
  return withDate(value, (date) => `${weekdayFormat.format(date)}, ${dateFormat.format(date)}`)
}

/* ---------- Machine values: calendar days as `YYYY-MM-DD`, for storing and comparing ---------- */

const isoDayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * Today's calendar date in Israel, not on the UTC server. Near midnight the two
 * disagree, and comparing against the server's date would silently use yesterday.
 */
export function todayIso(now: Date = new Date()): string {
  return isoDayFormat.format(now)
}

function isoParts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m, d]
}

/** Calendar-day arithmetic on a `YYYY-MM-DD` string, via UTC to dodge DST. */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = isoParts(iso)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** The last day of the month that is `monthsAhead` months after the month of `iso`. */
export function endOfMonthIso(iso: string, monthsAhead = 0): string {
  const [y, m] = isoParts(iso)
  // Day 0 of a month is the last day of the month before it
  return new Date(Date.UTC(y, m + monthsAhead, 0)).toISOString().slice(0, 10)
}

/** Whole days from `from` to `to`: positive when `to` is later. */
export function daysBetweenIso(from: string, to: string): number {
  const [y1, m1, d1] = isoParts(from)
  const [y2, m2, d2] = isoParts(to)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}
