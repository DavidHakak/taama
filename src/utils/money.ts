// כסף בכרטסת: כל החישובים נעשים באגורות שלמות, כדי שסכומים לא יצברו שגיאות עיגול
// של נקודה צפה. ממירים לשקלים רק בכתיבה למסד ובתצוגה.

/** ₪ (מספר, או מחרוזת numeric כפי שהיא חוזרת מהמסד) → אגורות שלמות. ערך חסר = 0 */
export function toAgorot(value: number | string | null | undefined): number {
  const n = typeof value === 'string' ? Number(value) : (value ?? 0)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

/** אגורות → ₪, לשליחה למסד */
export function fromAgorot(agorot: number): number {
  return agorot / 100
}

const moneyFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const wholeMoneyFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** אגורות → `₪4,050.00` (או `₪4,050` עם whole). סכום שלילי: `-₪50.00` */
export function formatMoney(agorot: number, { whole = false }: { whole?: boolean } = {}): string {
  const sign = agorot < 0 ? '-' : ''
  const shekels = Math.abs(agorot) / 100
  return `${sign}₪${(whole ? wholeMoneyFormat : moneyFormat).format(shekels)}`
}

/** קלט של משתמש ("1,250.5", "₪ 300") → אגורות, או null כשזה לא סכום תקין */
export function parseMoneyInput(input: string): number | null {
  const cleaned = input.replace(/[₪,\s]/g, '')
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null
  return Math.round(Number(cleaned) * 100)
}

/** אגורות → ערך לשדה קלט ("1250.50", ובלי אפסים מיותרים: "300") */
export function agorotToInput(agorot: number): string {
  return agorot % 100 === 0 ? String(agorot / 100) : (agorot / 100).toFixed(2)
}
