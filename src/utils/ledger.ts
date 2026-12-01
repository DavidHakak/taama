// כרטסת הלקוחות של הקייטרינג: תנאי תשלום ומועדים, סכום החיוב של אירוע, שיוך תשלומים
// לאירועים (FIFO), ובניית תמונת החשבון של לקוח. כולן פונקציות טהורות על נתונים שכבר
// נטענו, וכל הכסף באגורות שלמות (money.ts). את אותם כללים אוכף המסד בפונקציות ה-RPC
// שב-src/db/migrate_customer_ledger.ts.

import { addDaysIso, daysBetweenIso, endOfMonthIso, formatDate } from './dates'
import { formatMoney, toAgorot } from './money'

/* ================================ תנאי תשלום ================================ */

/** קוד תנאי תשלום כפי שהוא נשמר במסד: 'immediate' | 'eom' | 'eom+N' | 'net+N' */
export type PaymentTermsCode = string

export const PAYMENT_TERMS_PATTERN = /^(immediate|eom|eom\+\d{1,3}|net\+\d{1,3})$/

export type ParsedPaymentTerms =
  | { kind: 'immediate' }
  /** שוטף+days. days=0 הוא "שוטף" בלבד: סוף החודש */
  | { kind: 'eom'; days: number }
  /** days ימים מתאריך הבסיס */
  | { kind: 'net'; days: number }

export function parsePaymentTerms(code: string | null | undefined): ParsedPaymentTerms | null {
  if (!code || !PAYMENT_TERMS_PATTERN.test(code)) return null
  if (code === 'immediate') return { kind: 'immediate' }
  if (code === 'eom') return { kind: 'eom', days: 0 }
  const [kind, days] = code.split('+')
  return { kind: kind === 'net' ? 'net' : 'eom', days: Number(days) }
}

export function buildPaymentTermsCode(terms: ParsedPaymentTerms): PaymentTermsCode {
  if (terms.kind === 'immediate') return 'immediate'
  if (terms.kind === 'eom') return terms.days === 0 ? 'eom' : `eom+${terms.days}`
  return `net+${terms.days}`
}

export const PAYMENT_TERMS_PRESETS: { code: PaymentTermsCode; label: string }[] = [
  { code: 'immediate', label: 'מיידי' },
  { code: 'eom', label: 'שוטף' },
  { code: 'eom+30', label: 'שוטף + 30' },
  { code: 'eom+45', label: 'שוטף + 45' },
  { code: 'eom+60', label: 'שוטף + 60' },
  { code: 'eom+90', label: 'שוטף + 90' },
  { code: 'net+30', label: '30 יום' },
  { code: 'net+60', label: '60 יום' },
]

/**
 * איך סופרים שוטף+N כש-N הוא מספר שלם של חודשים (30, 60, 90):
 * - 'month_ends': סוף החודש ה-N/30 שאחרי חודש הבסיס (שוטף+30 על 15/11 → 31/12).
 *   כך העסק תיארך בעצמו את כל משימות מעקב התשלום שלו.
 * - 'days': סוף חודש הבסיס ועוד N ימים (שוטף+30 על 15/11 → 30/12), כלשון חוק מוסר תשלומים.
 * N שאינו כפולה של 30 (למשל שוטף+45) נספר תמיד בימים.
 */
export type EomPlusMode = 'month_ends' | 'days'
export const EOM_PLUS_MODE: EomPlusMode = 'month_ends'

/** 'eom+30' → 'שוטף + 30' */
export function formatPaymentTerms(code: string | null | undefined): string {
  const terms = parsePaymentTerms(code)
  if (!terms) return 'לא הוגדר'
  if (terms.kind === 'immediate') return 'מיידי'
  if (terms.kind === 'eom') return terms.days === 0 ? 'שוטף' : `שוטף + ${terms.days}`
  return `${terms.days} יום`
}

/** משפט קצר שמסביר מתי בפועל צריך לשלם */
export function describePaymentTerms(code: string | null | undefined, mode: EomPlusMode = EOM_PLUS_MODE): string {
  const terms = parsePaymentTerms(code)
  if (!terms) return ''
  if (terms.kind === 'immediate') return 'לתשלום ביום האירוע'
  if (terms.kind === 'net') return `לתשלום ${terms.days} יום אחרי האירוע`
  if (terms.days === 0) return 'לתשלום עד סוף החודש של האירוע'
  if (mode === 'month_ends' && terms.days % 30 === 0) {
    const months = terms.days / 30
    return months === 1 ? 'לתשלום עד סוף החודש שאחרי האירוע' : `לתשלום עד סוף החודש ה-${months} שאחרי האירוע`
  }
  return `לתשלום ${terms.days} יום אחרי סוף החודש של האירוע`
}

/** מועד התשלום לפי תאריך בסיס ותנאי תשלום. קוד לא תקין נספר כ"מיידי" */
export function computeDueDate(
  baseIso: string,
  terms: string | null | undefined,
  mode: EomPlusMode = EOM_PLUS_MODE
): string {
  const parsed = parsePaymentTerms(terms) ?? { kind: 'immediate' as const }
  if (parsed.kind === 'immediate') return baseIso
  if (parsed.kind === 'net') return addDaysIso(baseIso, parsed.days)
  if (mode === 'month_ends' && parsed.days % 30 === 0) return endOfMonthIso(baseIso, parsed.days / 30)
  return addDaysIso(endOfMonthIso(baseIso), parsed.days)
}

export interface DueDateFields {
  event_date: string
  invoice_date?: string | null
  payment_terms?: string | null
  payment_due_date?: string | null
}

export interface OrderDue {
  dueDate: string
  /** התנאים שחלים בפועל: של האירוע אם נקבעו לו, אחרת של הלקוח */
  terms: PaymentTermsCode
  /** מועד שנקבע ידנית לאירוע */
  manual: boolean
  /** נספר מתאריך האירוע כי עוד אין חשבונית, ולכן עשוי לזוז */
  estimated: boolean
}

/** מועד התשלום של אירוע: מועד ידני, אחרת מתאריך החשבונית (או האירוע) לפי התנאים */
export function orderDueDate(order: DueDateFields, customerTerms: string | null | undefined): OrderDue {
  const terms = order.payment_terms || customerTerms || 'immediate'
  if (order.payment_due_date) {
    return { dueDate: order.payment_due_date, terms, manual: true, estimated: false }
  }
  const base = order.invoice_date || order.event_date
  return {
    dueDate: computeDueDate(base, terms),
    terms,
    manual: false,
    estimated: !order.invoice_date && parsePaymentTerms(terms)?.kind !== 'immediate',
  }
}

/* ============================ סכום החיוב ומע"מ ============================ */

export interface ChargeFields {
  portions: number | string | null
  quote_base_price: number | string | null
  quote_starters_extra: number | string | null
  quote_portion_discount: number | string | null
  quote_global_discount: number | string | null
  quote_delivery_type: string | null
  quote_delivery_price: number | string | null
  vat_rate?: number | string | null
  prices_include_vat?: boolean | null
}

/** הסכום שהוזן בהזמנה, באגורות, לפני כל טיפול במע"מ */
export function orderQuoteTotal(o: ChargeFields): number {
  const perPortion =
    toAgorot(o.quote_base_price) + toAgorot(o.quote_starters_extra) - toAgorot(o.quote_portion_discount)
  const delivery = o.quote_delivery_type === 'delivery' ? toAgorot(o.quote_delivery_price) : 0
  return perPortion * Math.round(Number(o.portions) || 0) - toAgorot(o.quote_global_discount) + delivery
}

// vat_rate נשמר עם שתי ספרות אחרי הנקודה, ולכן אחוז × 100 הוא תמיד מספר שלם
const VAT_SCALE = 10_000

function vatBasisPoints(o: Pick<ChargeFields, 'vat_rate'>): number {
  return Math.round(Number(o.vat_rate ?? 0) * 100)
}

/**
 * "סה"כ לתשלום לקוח" באגורות. מקביל בדיוק לעמודה המחושבת orders.client_total,
 * כדי שעורך ההזמנה יציג את מה שהכרטסת תחייב עוד לפני השמירה.
 */
export function orderChargeTotal(o: ChargeFields): number {
  const quote = orderQuoteTotal(o)
  const bp = vatBasisPoints(o)
  if (o.prices_include_vat !== false || bp === 0) return quote
  return Math.round((quote * (VAT_SCALE + bp)) / VAT_SCALE)
}

export interface VatBreakdown {
  net: number
  vat: number
  gross: number
  /** שיעור המע"מ באחוזים (0 לעוסק פטור) */
  rate: number
}

/** פירוק החיוב ללפני מע"מ, מע"מ וסה"כ. gross הוא client_total מהמסד כשהוא ידוע */
export function vatBreakdown(o: ChargeFields | (Pick<ChargeFields, 'vat_rate' | 'prices_include_vat'>), gross: number): VatBreakdown {
  const bp = vatBasisPoints(o)
  if (bp === 0) return { net: gross, vat: 0, gross, rate: 0 }
  const net = Math.round((gross * VAT_SCALE) / (VAT_SCALE + bp))
  return { net, vat: gross - net, gross, rate: bp / 100 }
}

/* ================================== תוויות ================================== */

export const ORDER_STATUS_LABELS: Record<string, string> = {
  Draft: 'טיוטה',
  Confirmed: 'מאושר',
  Completed: 'הושלם',
  Paid: 'שולם',
}

/** אמצעי תשלום שאפשר לבחור ברישום תשלום. 'legacy' נוצר רק בהשלמת ההיסטוריה */
export const PAYMENT_METHODS = ['bank_transfer', 'cash', 'credit_card', 'check', 'bit', 'paybox', 'other'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number] | 'legacy'

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'העברה בנקאית',
  cash: 'מזומן',
  credit_card: 'כרטיס אשראי',
  check: "צ'ק",
  bit: 'ביט',
  paybox: 'פייבוקס',
  other: 'אחר',
  legacy: 'היסטורי',
}

export function paymentMethodLabel(method: string): string {
  return PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method
}

/** כותרת שדה האסמכתא לפי אמצעי התשלום (מזומן והיסטורי בלי אסמכתא) */
export const REFERENCE_LABELS: Partial<Record<PaymentMethod, string>> = {
  bank_transfer: 'אסמכתא',
  credit_card: 'מספר אישור',
  check: "מספר צ'ק",
  bit: 'אסמכתא',
  paybox: 'אסמכתא',
  other: 'אסמכתא',
}

/** "יום אחד" / "יומיים" / "5 ימים" */
export function daysLabel(days: number): string {
  if (days === 1) return 'יום אחד'
  if (days === 2) return 'יומיים'
  return `${days} ימים`
}

/* ============================== נתוני הכרטסת ============================== */

export interface LedgerCustomer {
  id: string
  name: string
  payment_terms: string | null
  credit_limit?: number | string | null
}

export interface LedgerOrder extends DueDateFields {
  id: string
  customer_id: string | null
  client_name: string
  status: string
  created_at?: string | null
  /** orders.client_total: סה"כ לתשלום לקוח (₪, כולל מע"מ אם יש) */
  client_total: number | string | null
  invoice_number?: string | null
  invoice_allocation_number?: string | null
  issues_receipt?: boolean | null
  vat_rate?: number | string | null
  prices_include_vat?: boolean | null
}

export interface LedgerAllocation {
  id?: string
  payment_id?: string
  order_id: string
  amount: number | string
}

export interface LedgerPayment {
  id: string
  customer_id: string
  payment_date: string
  amount: number | string
  method: string
  reference?: string | null
  installments?: number | null
  check_due_date?: string | null
  receipt_number?: string | null
  notes?: string | null
  created_at?: string | null
  payment_allocations?: LedgerAllocation[] | null
}

export type ItemState = 'paid' | 'prepaid' | 'partial' | 'open' | 'overdue' | 'future'

export interface ItemPaymentLine {
  paymentId: string
  paymentDate: string
  method: string
  reference: string | null
  /** החלק מהתשלום ששויך לאירוע הזה */
  amount: number
  /** סכום התשלום כולו */
  paymentAmount: number
}

export interface LedgerItem {
  order: LedgerOrder
  id: string
  name: string
  eventDate: string
  total: number
  paid: number
  remaining: number
  /** שיוכים מעבר לסכום האירוע (אחרי שהסכום שלו ירד); הם נספרים כזכות לקוח */
  overAllocated: number
  due: OrderDue
  state: ItemState
  /** האירוע עוד לא התקיים */
  isFuture: boolean
  /** נכלל ביתרה של היום: אירוע שכבר התקיים, או שהמועד שלו כבר עבר */
  inBalance: boolean
  /** ימי איחור (0 כשאין איחור) */
  daysOverdue: number
  /** ימים עד המועד (שלילי כשהמועד עבר) */
  daysUntilDue: number
  payments: ItemPaymentLine[]
  /** תאריך התשלום שסגר את האירוע במלואו */
  settledOn: string | null
  /** מוציאים עליו קבלה, הוא כבר התקיים ועדיין לא שולם, ואין לו מספר חשבונית */
  missingInvoice: boolean
  /** האירוע עבר אבל עדיין במצב 'מאושר' */
  passedConfirmed: boolean
}

export interface PaymentAllocationLine {
  orderId: string
  orderName: string
  eventDate: string
  amount: number
}

export interface LedgerPaymentView {
  payment: LedgerPayment
  id: string
  date: string
  amount: number
  method: string
  allocated: number
  unallocated: number
  allocations: PaymentAllocationLine[]
  isLegacy: boolean
  /** צ'ק שתאריך הפירעון שלו עוד לא הגיע */
  isPendingCheck: boolean
  /** שויך לאירוע שמוציאים עליו קבלה, ואין לו מספר קבלה */
  missingReceipt: boolean
}

export interface LedgerRow {
  key: string
  date: string
  kind: 'order' | 'payment'
  refId: string
  description: string
  detail: string
  debit: number
  credit: number
  /** יתרה מצטברת אחרי השורה. חיובי = הלקוח חייב */
  balance: number
  isFuture: boolean
}

export interface AgingBuckets {
  notDue: number
  d1_30: number
  d31_60: number
  d61_90: number
  d90p: number
}

export type AgingKey = keyof AgingBuckets

/** טווח הגיול לפי ימי האיחור. 0 ומטה = עוד לא הגיע מועד */
export function agingKeyForDays(daysOverdue: number): AgingKey {
  if (daysOverdue <= 0) return 'notDue'
  if (daysOverdue <= 30) return 'd1_30'
  if (daysOverdue <= 60) return 'd31_60'
  if (daysOverdue <= 90) return 'd61_90'
  return 'd90p'
}

export interface LedgerSummary {
  /** חיובים שכבר נכנסו ליתרה (אירועים שהתקיימו, או שמועדם עבר) */
  billed: number
  /** חיובים של אירועים עתידיים */
  futureBilled: number
  paidTotal: number
  /** יתרה פתוחה על אירועים שבתוך היתרה */
  openBalance: number
  /** יתרה לתשלום אחרי קיזוז זכות ותשלומים מראש. שלילי = ללקוח יש זכות */
  netBalance: number
  overdue: number
  overdueItemsCount: number
  oldestOverdueDays: number
  /** לתשלום בתוך dueSoonDays הימים הקרובים (כולל היום) */
  dueSoon: number
  notYetDue: number
  futureRemaining: number
  futurePrepaid: number
  unallocatedCredit: number
  pendingChecks: number
  pendingChecksCount: number
  aging: AgingBuckets
  /** ממוצע ימים בין המועד לתשלום שסגר את האירוע (שלילי = משלם מוקדם) */
  avgDaysLate: number | null
  lastPaymentDate: string | null
  openItemsCount: number
}

export interface CustomerLedger {
  customer: LedgerCustomer
  today: string
  /** האירועים לפי תאריך האירוע, מהישן לחדש */
  items: LedgerItem[]
  /** התשלומים לפי תאריך, מהישן לחדש */
  payments: LedgerPaymentView[]
  /** שורות הכרטסת בטווח התאריכים שהתבקש */
  rows: LedgerRow[]
  openingBalance: number
  closingBalance: number
  summary: LedgerSummary
  warnings: string[]
}

export interface LedgerOptions {
  today: string
  /** טווח לשורות הכרטסת: מה שלפני from נצבר ליתרת פתיחה, מה שאחרי to לא מוצג */
  from?: string | null
  to?: string | null
  dueSoonDays?: number
}

/**
 * מצב התשלום של אירוע לפי מה ששולם, מה שנותר והמועד. משותף לכרטסת ולרשימת ההזמנות,
 * כדי ששני המסכים יאמרו אותו דבר על אותו אירוע.
 */
export function paymentState(args: {
  paid: number
  remaining: number
  dueDate: string
  eventDate: string
  today: string
}): Pick<LedgerItem, 'state' | 'isFuture' | 'inBalance' | 'daysOverdue' | 'daysUntilDue'> {
  const { paid, remaining, dueDate, eventDate, today } = args
  const isFuture = eventDate > today
  const daysUntilDue = daysBetweenIso(today, dueDate)
  const isOverdue = remaining > 0 && dueDate < today

  let state: ItemState
  if (remaining <= 0) state = isFuture ? 'prepaid' : 'paid'
  else if (isOverdue) state = 'overdue'
  else if (paid > 0) state = 'partial'
  else if (isFuture) state = 'future'
  else state = 'open'

  return {
    state,
    isFuture,
    inBalance: !isFuture || isOverdue,
    daysOverdue: isOverdue ? -daysUntilDue : 0,
    daysUntilDue,
  }
}

interface EffectiveAllocation {
  payment: LedgerPayment
  orderId: string
  raw: number
  effective: number
}

const byPaymentChronology = (a: LedgerPayment, b: LedgerPayment) =>
  a.payment_date.localeCompare(b.payment_date) ||
  (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
  a.id.localeCompare(b.id)

/**
 * כל התמונה של לקוח: אירועים, תשלומים, שורות כרטסת ויתרות. את הקיבולת של אירוע
 * ממלאים התשלומים הוותיקים קודם, וכל שיוך מעבר לסכום האירוע (או לאירוע שאינו פעיל)
 * נספר כזכות לקוח — כמו שהמסד מקצץ אותו בסנכרון.
 */
export function buildCustomerLedger(
  input: { customer: LedgerCustomer; orders: LedgerOrder[]; payments: LedgerPayment[] },
  options: LedgerOptions
): CustomerLedger {
  const { customer } = input
  const { today, from, to, dueSoonDays = 30 } = options
  const warnings: string[] = []

  const payments = [...input.payments].sort(byPaymentChronology)
  const ordersById = new Map(input.orders.map((o) => [o.id, o]))
  const billable = input.orders
    .filter((o) => o.status !== 'Draft')
    .sort((a, b) => a.event_date.localeCompare(b.event_date) || (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  const billableIds = new Set(billable.map((o) => o.id))

  // שיוכים לפי אירוע, מהתשלום הוותיק לחדש
  const allocationsByOrder = new Map<string, EffectiveAllocation[]>()
  const effectiveByPayment = new Map<string, EffectiveAllocation[]>()
  for (const payment of payments) {
    const list: EffectiveAllocation[] = []
    for (const a of payment.payment_allocations ?? []) {
      const entry: EffectiveAllocation = { payment, orderId: a.order_id, raw: toAgorot(a.amount), effective: 0 }
      list.push(entry)
      if (billableIds.has(a.order_id)) {
        const forOrder = allocationsByOrder.get(a.order_id) ?? []
        forOrder.push(entry)
        allocationsByOrder.set(a.order_id, forOrder)
      } else {
        const order = ordersById.get(a.order_id)
        warnings.push(
          order
            ? `תשלום מ-${formatDate(payment.payment_date)} משויך ל"${order.client_name}" שבמצב טיוטה, ולכן נספר כזכות לקוח.`
            : `תשלום מ-${formatDate(payment.payment_date)} משויך לאירוע שאינו של הלקוח, ולכן נספר כזכות לקוח.`
        )
      }
    }
    effectiveByPayment.set(payment.id, list)
  }

  const items: LedgerItem[] = billable.map((order) => {
    const total = toAgorot(order.client_total)
    const capacity = Math.max(total, 0)
    let paid = 0
    let rawSum = 0
    const lines: ItemPaymentLine[] = []
    let settledOn: string | null = null

    for (const entry of allocationsByOrder.get(order.id) ?? []) {
      rawSum += entry.raw
      entry.effective = Math.max(0, Math.min(entry.raw, capacity - paid))
      paid += entry.effective
      if (entry.effective > 0) {
        lines.push({
          paymentId: entry.payment.id,
          paymentDate: entry.payment.payment_date,
          method: entry.payment.method,
          reference: entry.payment.reference ?? null,
          amount: entry.effective,
          paymentAmount: toAgorot(entry.payment.amount),
        })
        if (paid >= capacity && capacity > 0 && !settledOn) settledOn = entry.payment.payment_date
      }
    }

    const overAllocated = Math.max(0, rawSum - paid)
    if (overAllocated > 0) {
      warnings.push(`ל"${order.client_name}" שויכו ${formatMoney(overAllocated)} מעבר לסכום האירוע, והם נספרים כזכות לקוח.`)
    }

    const remaining = capacity - paid
    const due = orderDueDate(order, customer.payment_terms)
    const { state, isFuture, inBalance, daysOverdue, daysUntilDue } = paymentState({
      paid,
      remaining,
      dueDate: due.dueDate,
      eventDate: order.event_date,
      today,
    })

    return {
      order,
      id: order.id,
      name: order.client_name,
      eventDate: order.event_date,
      total,
      paid,
      remaining,
      overAllocated,
      due,
      state,
      isFuture,
      inBalance,
      daysOverdue,
      daysUntilDue,
      payments: lines,
      settledOn: remaining <= 0 ? settledOn : null,
      missingInvoice: order.issues_receipt === true && !order.invoice_number && !isFuture && remaining > 0,
      passedConfirmed: order.status === 'Confirmed' && order.event_date < today,
    }
  })

  const itemsById = new Map(items.map((i) => [i.id, i]))

  const paymentViews: LedgerPaymentView[] = payments.map((payment) => {
    const amount = toAgorot(payment.amount)
    const allocations: PaymentAllocationLine[] = []
    let allocated = 0
    let touchesReceiptOrder = false
    for (const entry of effectiveByPayment.get(payment.id) ?? []) {
      if (entry.effective <= 0) continue
      const item = itemsById.get(entry.orderId)
      allocated += entry.effective
      allocations.push({
        orderId: entry.orderId,
        orderName: item?.name ?? '',
        eventDate: item?.eventDate ?? '',
        amount: entry.effective,
      })
      if (item?.order.issues_receipt === true) touchesReceiptOrder = true
    }
    const isLegacy = payment.method === 'legacy'
    return {
      payment,
      id: payment.id,
      date: payment.payment_date,
      amount,
      method: payment.method,
      allocated,
      unallocated: amount - allocated,
      allocations,
      isLegacy,
      isPendingCheck: payment.method === 'check' && !!payment.check_due_date && payment.check_due_date > today,
      missingReceipt: !isLegacy && !payment.receipt_number && touchesReceiptOrder,
    }
  })

  /* ---------------------------- שורות הכרטסת ---------------------------- */

  // מתי נוצרה כל שורה, לסדר יציב בתוך אותו יום
  const createdAt = new Map<string, string>([
    ...items.map((item): [string, string] => [`order-${item.id}`, item.order.created_at ?? '']),
    ...paymentViews.map((view): [string, string] => [`payment-${view.id}`, view.payment.created_at ?? '']),
  ])
  const allRows: Omit<LedgerRow, 'balance'>[] = [
    ...items.map((item) => ({
      key: `order-${item.id}`,
      date: item.eventDate,
      kind: 'order' as const,
      refId: item.id,
      description: item.name,
      detail: [
        item.order.invoice_number ? `חשבונית ${item.order.invoice_number}` : null,
        `לתשלום עד ${formatDate(item.due.dueDate)}${item.due.estimated ? ' (משוער)' : ''}`,
      ]
        .filter(Boolean)
        .join(' · '),
      debit: item.total,
      credit: 0,
      isFuture: item.isFuture,
    })),
    ...paymentViews.map((view) => ({
      key: `payment-${view.id}`,
      date: view.date,
      kind: 'payment' as const,
      refId: view.id,
      description: [paymentMethodLabel(view.method), view.payment.reference].filter(Boolean).join(' · '),
      detail:
        view.allocations.length > 0
          ? `על ${view.allocations.map((a) => a.orderName).join(', ')}`
          : 'לא שויך לאירוע',
      debit: 0,
      credit: view.amount,
      isFuture: false,
    })),
  ]
    // באותו יום החיוב קודם לתשלום, כדי שהיתרה לא תיראה שלילית לרגע
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.kind === b.kind ? 0 : a.kind === 'order' ? -1 : 1) ||
        (createdAt.get(a.key) ?? '').localeCompare(createdAt.get(b.key) ?? '') ||
        a.refId.localeCompare(b.refId)
    )

  let balance = 0
  let openingBalance = 0
  const rows: LedgerRow[] = []
  for (const row of allRows) {
    balance += row.debit - row.credit
    if (from && row.date < from) {
      openingBalance = balance
      continue
    }
    if (to && row.date > to) continue
    rows.push({ ...row, balance })
  }
  const closingBalance = rows.length > 0 ? rows[rows.length - 1].balance : openingBalance

  /* ------------------------------- סיכומים ------------------------------- */

  const summary: LedgerSummary = {
    billed: 0,
    futureBilled: 0,
    paidTotal: 0,
    openBalance: 0,
    netBalance: 0,
    overdue: 0,
    overdueItemsCount: 0,
    oldestOverdueDays: 0,
    dueSoon: 0,
    notYetDue: 0,
    futureRemaining: 0,
    futurePrepaid: 0,
    unallocatedCredit: 0,
    pendingChecks: 0,
    pendingChecksCount: 0,
    aging: { notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0 },
    avgDaysLate: null,
    lastPaymentDate: null,
    openItemsCount: 0,
  }

  const lateness: number[] = []
  for (const item of items) {
    if (item.inBalance) {
      summary.billed += item.total
      summary.openBalance += item.remaining
      if (item.remaining > 0) summary.openItemsCount += 1
    } else {
      summary.futureBilled += item.total
      summary.futureRemaining += item.remaining
      summary.futurePrepaid += item.paid
    }

    if (item.state === 'overdue') {
      summary.overdue += item.remaining
      summary.overdueItemsCount += 1
      summary.oldestOverdueDays = Math.max(summary.oldestOverdueDays, item.daysOverdue)
      summary.aging[agingKeyForDays(item.daysOverdue)] += item.remaining
    } else if (item.inBalance && item.remaining > 0) {
      summary.notYetDue += item.remaining
      summary.aging.notDue += item.remaining
    }

    if (item.remaining > 0 && item.daysUntilDue >= 0 && item.daysUntilDue <= dueSoonDays) {
      summary.dueSoon += item.remaining
    }
    if (item.settledOn) lateness.push(daysBetweenIso(item.due.dueDate, item.settledOn))
  }

  for (const view of paymentViews) {
    summary.paidTotal += view.amount
    summary.unallocatedCredit += view.unallocated
    if (view.isPendingCheck) {
      summary.pendingChecks += view.amount
      summary.pendingChecksCount += 1
    }
    if (!summary.lastPaymentDate || view.date > summary.lastPaymentDate) summary.lastPaymentDate = view.date
  }

  summary.netBalance = summary.billed - summary.paidTotal
  summary.avgDaysLate =
    lateness.length > 0 ? Math.round(lateness.reduce((sum, d) => sum + d, 0) / lateness.length) : null

  for (const item of items) {
    if (item.passedConfirmed) {
      warnings.push(`"${item.name}" מ-${formatDate(item.eventDate)} כבר התקיים, אבל עדיין במצב 'מאושר'.`)
    }
  }

  return {
    customer,
    today,
    items,
    payments: paymentViews,
    rows,
    openingBalance,
    closingBalance,
    summary,
    warnings,
  }
}

/* ================================== שיוך ================================== */

export interface AllocatableItem {
  orderId: string
  dueDate: string
  eventDate: string
  createdAt?: string | null
  /** כמה עוד אפשר לשייך לאירוע, באגורות */
  remaining: number
}

export interface AllocationLine {
  orderId: string
  amount: number
}

const fifoOrder = (a: AllocatableItem, b: AllocatableItem) =>
  a.dueDate.localeCompare(b.dueDate) ||
  a.eventDate.localeCompare(b.eventDate) ||
  (a.createdAt ?? '').localeCompare(b.createdAt ?? '') ||
  a.orderId.localeCompare(b.orderId)

/** חלוקת סכום לאירועים: המועד המוקדם ביותר נסגר ראשון, והיתרה עוברת לאירוע הבא */
export function allocateFifo(
  amount: number,
  items: AllocatableItem[]
): { lines: AllocationLine[]; unallocated: number } {
  let left = Math.max(0, amount)
  const lines: AllocationLine[] = []
  for (const item of [...items].filter((i) => i.remaining > 0).sort(fifoOrder)) {
    if (left <= 0) break
    const take = Math.min(left, item.remaining)
    lines.push({ orderId: item.orderId, amount: take })
    left -= take
  }
  return { lines, unallocated: left }
}

export interface OpenItem extends AllocatableItem {
  item: LedgerItem
  /** כמה מהתשלום שבעריכה כבר משויך לאירוע הזה */
  currentAllocation: number
}

/**
 * האירועים שאפשר לשייך אליהם תשלום. בעריכת תשלום, השיוכים שלו עצמו חוזרים
 * ליתרה הפנויה של כל אירוע, כדי שאפשר יהיה לחלק אותו מחדש.
 */
export function openItemsForAllocation(ledger: CustomerLedger, editingPaymentId?: string | null): OpenItem[] {
  const editing = editingPaymentId ? ledger.payments.find((p) => p.id === editingPaymentId) : undefined
  return ledger.items
    .map((item) => {
      const currentAllocation = editing?.allocations.find((a) => a.orderId === item.id)?.amount ?? 0
      return {
        item,
        orderId: item.id,
        dueDate: item.due.dueDate,
        eventDate: item.eventDate,
        createdAt: item.order.created_at,
        remaining: item.remaining + currentAllocation,
        currentAllocation,
      }
    })
    .filter((open) => open.remaining > 0)
    .sort(fifoOrder)
}

/** קיזוז הזכות הפתוחה מול החובות: התשלום הוותיק קודם, לאירוע שמועדו המוקדם ביותר */
export function planCreditApplication(
  ledger: CustomerLedger
): { payment_id: string; order_id: string; amount: number }[] {
  const remaining = new Map(ledger.items.map((item) => [item.id, item.remaining]))
  const plan: { payment_id: string; order_id: string; amount: number }[] = []
  for (const view of ledger.payments) {
    if (view.unallocated <= 0) continue
    const openItems: AllocatableItem[] = ledger.items.map((item) => ({
      orderId: item.id,
      dueDate: item.due.dueDate,
      eventDate: item.eventDate,
      createdAt: item.order.created_at,
      remaining: remaining.get(item.id) ?? 0,
    }))
    const { lines } = allocateFifo(view.unallocated, openItems)
    for (const line of lines) {
      plan.push({ payment_id: view.id, order_id: line.orderId, amount: line.amount })
      remaining.set(line.orderId, (remaining.get(line.orderId) ?? 0) - line.amount)
    }
  }
  return plan
}

/* =============================== מצב לתצוגה =============================== */

export function itemStateLabel(item: Pick<LedgerItem, 'state' | 'daysOverdue' | 'paid'>): string {
  switch (item.state) {
    case 'paid':
      return 'שולם'
    case 'prepaid':
      return 'שולם מראש'
    case 'partial':
      return 'שולם חלקית'
    case 'overdue':
      return `באיחור ${daysLabel(item.daysOverdue)}${item.paid > 0 ? ' · חלקי' : ''}`
    case 'future':
      return 'עתידי'
    default:
      return 'פתוח'
  }
}

/* ============================== תחזית גבייה ============================== */

export interface ForecastEntry {
  customerId: string
  customerName: string
  item: LedgerItem
}

export interface ForecastCheck {
  customerId: string
  customerName: string
  payment: LedgerPaymentView
}

export interface ForecastBucket {
  /** 'overdue' | 'YYYY-MM' | 'later' */
  key: string
  label: string
  open: number
  checks: number
  entries: ForecastEntry[]
  checkEntries: ForecastCheck[]
}

const monthLabelFormat = new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function monthLabel(monthKey: string): string {
  return monthLabelFormat.format(new Date(`${monthKey}-01T12:00:00Z`))
}

/**
 * כמה כסף צפוי להיכנס: יתרות פתוחות לפי חודש המועד (מה שמועדו עבר — "באיחור"),
 * וצ'קים שכבר התקבלו לפי חודש הפירעון שלהם.
 */
export function collectionsForecast(
  ledgers: CustomerLedger[],
  today: string,
  months = 6
): ForecastBucket[] {
  const buckets: ForecastBucket[] = [{ key: 'overdue', label: 'באיחור', open: 0, checks: 0, entries: [], checkEntries: [] }]
  const monthKeys: string[] = []
  for (let i = 0; i < months; i++) monthKeys.push(endOfMonthIso(today, i).slice(0, 7))
  for (const key of monthKeys) buckets.push({ key, label: monthLabel(key), open: 0, checks: 0, entries: [], checkEntries: [] })
  buckets.push({ key: 'later', label: 'מאוחר יותר', open: 0, checks: 0, entries: [], checkEntries: [] })
  const byKey = new Map(buckets.map((b) => [b.key, b]))
  const bucketFor = (date: string) => byKey.get(date.slice(0, 7)) ?? byKey.get('later')!

  for (const ledger of ledgers) {
    const { id: customerId, name: customerName } = ledger.customer
    for (const item of ledger.items) {
      if (item.remaining <= 0) continue
      const bucket = item.state === 'overdue' ? byKey.get('overdue')! : bucketFor(item.due.dueDate)
      bucket.open += item.remaining
      bucket.entries.push({ customerId, customerName, item })
    }
    for (const payment of ledger.payments) {
      if (!payment.isPendingCheck || !payment.payment.check_due_date) continue
      const bucket = bucketFor(payment.payment.check_due_date)
      bucket.checks += payment.amount
      bucket.checkEntries.push({ customerId, customerName, payment })
    }
  }

  for (const bucket of buckets) {
    bucket.entries.sort((a, b) => a.item.due.dueDate.localeCompare(b.item.due.dueDate))
  }
  return buckets
}

/* ============================== יומן תקבולים ============================== */

export interface JournalRow {
  date: string
  customerName: string
  customerTaxId: string | null
  amount: number
  method: string
  reference: string | null
  installments: number | null
  checkDueDate: string | null
  receiptNumber: string | null
  events: string
  notes: string | null
}

// תא שמתחיל ב-= + - @ נקרא באקסל כנוסחה
function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (typeof value === 'string' && /^[=+\-@]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** CSV לרואה החשבון, עם BOM כדי שאקסל יקרא את העברית */
export function paymentsCsv(rows: JournalRow[]): string {
  const header = ['תאריך', 'לקוח', 'ח.פ', 'סכום', 'אמצעי תשלום', 'אסמכתא', 'תשלומים', "פירעון צ'ק", 'מספר קבלה', 'אירועים', 'הערות']
  const lines = rows.map((r) => [
    formatDate(r.date),
    r.customerName,
    r.customerTaxId,
    (r.amount / 100).toFixed(2),
    paymentMethodLabel(r.method),
    r.reference,
    r.installments,
    r.checkDueDate ? formatDate(r.checkDueDate) : '',
    r.receiptNumber,
    r.events,
    r.notes,
  ])
  return '﻿' + [header, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n')
}

/* ================================= תזכורת ================================= */

/** טלפון ישראלי (05X..., 03...) למספר בינלאומי של וואטסאפ (972...), או null */
export function toWhatsappPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (/^972\d{8,9}$/.test(digits)) return digits
  if (/^0\d{8,9}$/.test(digits)) return `972${digits.slice(1)}`
  return null
}

export function buildReminderText(
  ledger: CustomerLedger,
  settings: { businessName?: string | null; paymentInstructions?: string | null } = {}
): string {
  const businessName = settings.businessName?.trim() || 'קייטרינג טעמא'
  const open = ledger.items
    .filter((item) => item.inBalance && item.remaining > 0)
    .sort((a, b) => a.due.dueDate.localeCompare(b.due.dueDate))
  const { summary } = ledger

  const lines = [`שלום ${ledger.customer.name},`, '', `ריכוז היתרה הפתוחה שלך ב${businessName}:`]
  for (const item of open) {
    const late = item.state === 'overdue' ? ` (באיחור ${daysLabel(item.daysOverdue)})` : ''
    lines.push(
      `• ${item.name} (${formatDate(item.eventDate)}) – ${formatMoney(item.remaining)}, לתשלום עד ${formatDate(item.due.dueDate)}${late}`
    )
  }
  if (summary.unallocatedCredit > 0) {
    lines.push(`• זכות לטובתך שטרם קוזזה: ${formatMoney(summary.unallocatedCredit)}`)
  }
  lines.push('')
  lines.push(
    `סה"כ לתשלום: ${formatMoney(Math.max(summary.netBalance, 0))}` +
      (summary.overdue > 0 ? ` (מתוכם ${formatMoney(summary.overdue)} באיחור)` : '')
  )
  const instructions = settings.paymentInstructions?.trim()
  if (instructions) lines.push('', instructions)
  lines.push('', 'תודה רבה!')
  return lines.join('\n')
}
