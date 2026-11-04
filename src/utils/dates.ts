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
