'use client'

import { useMemo, useState } from 'react'
import {
  Banknote,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  CreditCard,
  Landmark,
  Loader2,
  ScrollText,
  Smartphone,
  Sparkles,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { DateInput } from '@/components/ui/DateInput'
import Money from '@/components/ledger/Money'
import PaymentStateBadge from '@/components/ledger/PaymentStateBadge'
import { errorMessage } from '@/components/ledger/ledgerData'
import { formatDate, todayIso } from '@/utils/dates'
import { agorotToInput, formatMoney, fromAgorot, parseMoneyInput, toAgorot } from '@/utils/money'
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  REFERENCE_LABELS,
  allocateFifo,
  openItemsForAllocation,
  type CustomerLedger,
  type OpenItem,
  type PaymentMethod,
} from '@/utils/ledger'

const METHOD_ICONS: Record<PaymentMethod, LucideIcon> = {
  bank_transfer: Landmark,
  cash: Banknote,
  credit_card: CreditCard,
  check: ScrollText,
  bit: Smartphone,
  paybox: Smartphone,
  other: CircleDollarSign,
  legacy: Wallet,
}

export interface SavedPaymentResult {
  paymentId: string
  /** האירועים שהסטטוס שלהם עודכן בעקבות התשלום */
  orders: { id: string; status: string; paid: number; released: number }[]
}

interface RecordPaymentModalProps {
  isOpen: boolean
  ledger: CustomerLedger
  /** מזהה תשלום לעריכה; בלעדיו נוצר תשלום חדש */
  paymentId?: string | null
  /** תשלום על אירוע מסוים: הסכום מתחיל ביתרה שלו וכולו משויך אליו */
  focusOrderId?: string | null
  onClose: () => void
  onSaved: (result: SavedPaymentResult) => void
}

// החלון נבנה מחדש בכל פתיחה, כך שהטופס מתאתחל מה-props בלי effect
export default function RecordPaymentModal({ isOpen, ...props }: RecordPaymentModalProps) {
  if (!isOpen) return null
  return <RecordPaymentDialog {...props} />
}

const inputClass =
  'w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white placeholder-zinc-600 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold disabled:opacity-50'
const labelClass = 'block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2'

function RecordPaymentDialog({
  ledger,
  paymentId = null,
  focusOrderId = null,
  onClose,
  onSaved,
}: Omit<RecordPaymentModalProps, 'isOpen'>) {
  const supabase = createClient()
  const today = todayIso()
  const editing = paymentId ? ledger.payments.find((p) => p.id === paymentId) ?? null : null
  const openItems = useMemo(() => openItemsForAllocation(ledger, paymentId), [ledger, paymentId])
  // תשלום על אירוע מסוים — או עריכה של תשלום שכולו הלך לאירוע אחד (למשל תשלום היסטורי):
  // האירוע הזה נשאר במוקד כשמשנים את הסכום
  const focusId =
    focusOrderId ?? (editing && editing.allocations.length === 1 ? editing.allocations[0].orderId : null)
  const focusItem = focusId ? openItems.find((o) => o.orderId === focusId) ?? null : null

  const currentItems = openItems.filter((o) => !o.item.isFuture || o.item.state === 'overdue')
  const futureItems = openItems.filter((o) => o.item.isFuture && o.item.state !== 'overdue')

  /**
   * חלוקה אוטומטית. כשהתשלום נרשם על אירוע מסוים הוא מקבל ראשון (עד היתרה שלו), וכל
   * השאר — לפי המועד הוותיק ביותר: קודם אירועים שכבר התקיימו, ורק אחר כך עתידיים.
   */
  const autoAllocate = (total: number): Record<string, string> => {
    const lines: { orderId: string; amount: number }[] = []
    let rest = total
    if (focusItem) {
      const take = Math.min(rest, focusItem.remaining)
      if (take > 0) lines.push({ orderId: focusItem.orderId, amount: take })
      rest -= take
    }
    const others = (list: OpenItem[]) => list.filter((o) => o.orderId !== focusItem?.orderId)
    const first = allocateFifo(rest, others(currentItems))
    const second = allocateFifo(first.unallocated, others(futureItems))
    return Object.fromEntries([...lines, ...first.lines, ...second.lines].map((l) => [l.orderId, agorotToInput(l.amount)]))
  }

  // ברירת מחדל: בעריכה — מה שנשמר; על אירוע מסוים — היתרה שלו; אחרת ריק
  const initialAmount = editing ? editing.amount : focusItem ? focusItem.remaining : 0
  const initialLines = (): Record<string, string> => {
    if (editing) {
      return Object.fromEntries(editing.allocations.map((a) => [a.orderId, agorotToInput(a.amount)]))
    }
    return focusItem ? autoAllocate(initialAmount) : {}
  }

  const [date, setDate] = useState(editing?.date ?? today)
  const [amountText, setAmountText] = useState(initialAmount > 0 ? agorotToInput(initialAmount) : '')
  const [method, setMethod] = useState<PaymentMethod>((editing?.method as PaymentMethod) ?? 'bank_transfer')
  const [reference, setReference] = useState(editing?.payment.reference ?? '')
  const [installments, setInstallments] = useState(editing?.payment.installments ? String(editing.payment.installments) : '1')
  const [checkDueDate, setCheckDueDate] = useState(editing?.payment.check_due_date ?? '')
  const [receiptNumber, setReceiptNumber] = useState(editing?.payment.receipt_number ?? '')
  const [notes, setNotes] = useState(editing?.payment.notes ?? '')
  const [lines, setLines] = useState<Record<string, string>>(initialLines)
  // החלוקה מתעדכנת אוטומטית לפי הסכום (גם כשמקלידים סכום חלקי לאירוע מסוים),
  // עד שהמשתמש עורך שורה בעצמו. תשלום שהתחלק בין כמה אירועים שומר את החלוקה שנשמרה
  const [manualLines, setManualLines] = useState(!!editing && !focusItem)
  const [showFuture, setShowFuture] = useState(openItems.some((o) => o.item.isFuture && toAgorot(lines[o.orderId] || 0) > 0))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const amount = parseMoneyInput(amountText) ?? 0
  const lineAmount = (orderId: string) => parseMoneyInput(lines[orderId] ?? '') ?? 0
  const allocatedTotal = openItems.reduce((sum, o) => sum + lineAmount(o.orderId), 0)
  const leftover = amount - allocatedTotal

  const handleAmountChange = (text: string) => {
    setAmountText(text)
    if (!manualLines) setLines(autoAllocate(parseMoneyInput(text) ?? 0))
  }

  const handleLineChange = (orderId: string, text: string) => {
    setManualLines(true)
    setLines((prev) => ({ ...prev, [orderId]: text }))
  }

  const resetAuto = () => {
    setManualLines(false)
    setLines(autoAllocate(amount))
  }

  const clearLines = () => {
    setManualLines(true)
    setLines({})
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!date) return setError('יש לבחור תאריך תשלום')
    if (date > today) return setError('תאריך התשלום לא יכול להיות עתידי. לצ\'ק דחוי יש שדה "תאריך פירעון".')
    if (amount <= 0) return setError('יש להזין סכום תשלום')
    if (method === 'credit_card') {
      const n = Number(installments)
      if (!Number.isInteger(n) || n < 1 || n > 36) return setError('מספר התשלומים באשראי צריך להיות בין 1 ל-36')
    }

    const allocations: { order_id: string; amount: number }[] = []
    for (const open of openItems) {
      const text = lines[open.orderId]
      if (!text || !text.trim()) continue
      const value = parseMoneyInput(text)
      if (value === null) return setError(`הסכום לאירוע "${open.item.name}" אינו תקין`)
      if (value === 0) continue
      if (value > open.remaining) {
        return setError(`לאירוע "${open.item.name}" נותרו לתשלום ${formatMoney(open.remaining)} בלבד`)
      }
      allocations.push({ order_id: open.orderId, amount: fromAgorot(value) })
    }
    if (allocatedTotal > amount) return setError('החלוקה לאירועים גבוהה מסכום התשלום')

    try {
      setSubmitting(true)
      const { data, error: rpcError } = await supabase.rpc('save_customer_payment', {
        p_payment_id: paymentId,
        p_payment: {
          customer_id: ledger.customer.id,
          payment_date: date,
          amount: fromAgorot(amount),
          method,
          reference: method === 'cash' ? '' : reference,
          installments: method === 'credit_card' ? installments : '',
          check_due_date: method === 'check' ? checkDueDate : '',
          receipt_number: receiptNumber,
          notes,
        },
        p_allocations: allocations,
      })
      if (rpcError) throw rpcError
      const result = data as { payment_id: string; orders: SavedPaymentResult['orders'] }
      onSaved({ paymentId: result.payment_id, orders: result.orders ?? [] })
    } catch (err: unknown) {
      console.error('Error saving payment:', err)
      setError(errorMessage(err, 'שגיאה בשמירת התשלום'))
      setSubmitting(false)
    }
  }

  const methodOptions: PaymentMethod[] = editing?.method === 'legacy' ? [...PAYMENT_METHODS, 'legacy'] : [...PAYMENT_METHODS]
  const referenceLabel = REFERENCE_LABELS[method]

  const renderLine = (open: OpenItem) => {
    const { item } = open
    return (
      <div key={open.orderId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 bg-black/40 border border-zinc-900 rounded-xl">
        <div className="flex-1 min-w-[150px]">
          <span className="block text-xs font-bold text-zinc-200">{item.name}</span>
          <span className="block text-[11px] font-semibold text-zinc-500">
            {formatDate(item.eventDate)} · לתשלום עד {formatDate(item.due.dueDate)}
            {item.due.estimated ? ' (משוער)' : ''} · נותרו <Money value={open.remaining} />
          </span>
        </div>
        <PaymentStateBadge item={item} />
        <input
          type="text"
          inputMode="decimal"
          dir="ltr"
          disabled={submitting}
          value={lines[open.orderId] ?? ''}
          onChange={(e) => handleLineChange(open.orderId, e.target.value)}
          placeholder="0"
          aria-label={`סכום לאירוע ${item.name}`}
          className="w-28 px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white placeholder-zinc-600 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none text-right font-mono font-semibold disabled:opacity-50"
        />
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs" dir="rtl">
      <div className="w-full max-w-2xl max-h-[calc(100dvh-2rem)] flex flex-col bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        <div className="h-14 shrink-0 flex items-center justify-between px-6 border-b border-zinc-900">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Wallet className="h-5 w-5 text-amber-500" />
            {editing ? 'עריכת תשלום' : 'רישום תשלום'} · {ledger.customer.name}
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1 hover:bg-zinc-900 text-zinc-400 hover:text-white rounded-lg transition-all cursor-pointer disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="shrink-0 p-4 bg-red-500/10 border-b border-red-500/20 text-red-400 text-xs font-semibold text-right">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col text-right">
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>
                  תאריך התשלום <span className="text-amber-500">*</span>
                </label>
                <DateInput
                  required
                  max={today}
                  disabled={submitting}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm font-semibold"
                />
              </div>
              <div>
                <label className={labelClass}>
                  סכום (₪) <span className="text-amber-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  required
                  autoFocus={!editing}
                  disabled={submitting}
                  value={amountText}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  placeholder="0.00"
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            {editing?.isLegacy && (
              <p className="p-3 bg-amber-500/5 border border-amber-500/20 rounded-xl text-[11px] font-semibold text-amber-300 leading-relaxed">
                התשלום הזה נרשם אוטומטית כשהכרטסת הופעלה, בתאריך משוער לפי תנאי התשלום. עדכן את התאריך, בחר את אמצעי התשלום
                האמיתי והוסף אסמכתא ומספר קבלה. אם האירוע שולם בכמה תשלומים — הזן כאן את הראשון, והיתרה תיפתח לרישום התשלום הבא.
              </p>
            )}

            <div>
              <label className={labelClass}>אמצעי תשלום</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {methodOptions.map((m) => {
                  const Icon = METHOD_ICONS[m]
                  const selected = method === m
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={submitting}
                      onClick={() => setMethod(m)}
                      className={`flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold rounded-xl border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                          : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {PAYMENT_METHOD_LABELS[m]}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {referenceLabel && (
                <div>
                  <label className={labelClass}>
                    {referenceLabel} <span className="text-zinc-600 normal-case">(אופציונלי)</span>
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    disabled={submitting}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              )}
              {method === 'credit_card' && (
                <div>
                  <label className={labelClass}>מספר תשלומים</label>
                  <input
                    type="number"
                    min={1}
                    max={36}
                    inputMode="numeric"
                    disabled={submitting}
                    value={installments}
                    onChange={(e) => setInstallments(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}
              {method === 'check' && (
                <div>
                  <label className={labelClass}>
                    תאריך פירעון <span className="text-zinc-600 normal-case">(לצ&apos;ק דחוי)</span>
                  </label>
                  <DateInput
                    disabled={submitting}
                    value={checkDueDate}
                    onChange={(e) => setCheckDueDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm font-semibold"
                  />
                </div>
              )}
              <div>
                <label className={labelClass}>
                  מספר קבלה <span className="text-zinc-600 normal-case">(אופציונלי)</span>
                </label>
                <input
                  type="text"
                  dir="ltr"
                  disabled={submitting}
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>
                הערות <span className="text-zinc-600 normal-case">(אופציונלי)</span>
              </label>
              <textarea
                rows={2}
                disabled={submitting}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={`${inputClass} font-normal resize-y`}
              />
            </div>

            {/* Allocation to events */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className={`${labelClass} mb-0`}>על אילו אירועים?</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={submitting || openItems.length === 0}
                    onClick={resetAuto}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold rounded-lg border border-zinc-800 text-zinc-300 hover:text-amber-400 hover:border-amber-500/30 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    חלק אוטומטית
                  </button>
                  <button
                    type="button"
                    disabled={submitting || allocatedTotal === 0}
                    onClick={clearLines}
                    className="px-3 py-1.5 text-[11px] font-bold rounded-lg border border-zinc-800 text-zinc-400 hover:text-white transition-all cursor-pointer disabled:opacity-50"
                  >
                    נקה
                  </button>
                </div>
              </div>
              <p className="text-[11px] font-semibold text-zinc-500">
                {focusItem
                  ? `התשלום הולך קודם ל"${focusItem.item.name}". סכום חלקי משאיר בו יתרה לתשלום הבא, ועודף עובר לאירועים הפתוחים הוותיקים.`
                  : 'החלוקה האוטומטית סוגרת קודם את האירוע שמועד התשלום שלו הכי מוקדם, ומה שנשאר עובר לאירוע הבא.'}
              </p>

              {openItems.length === 0 ? (
                <p className="text-xs font-semibold text-zinc-500 p-3 bg-black/40 border border-zinc-900 rounded-xl">
                  אין אירועים פתוחים ללקוח. התשלום יישמר כזכות לקוח ויקוזז מאירועים הבאים.
                </p>
              ) : (
                <>
                  {currentItems.map(renderLine)}
                  {futureItems.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowFuture((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-400 hover:text-white transition-colors cursor-pointer"
                      >
                        {showFuture ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        אירועים עתידיים ({futureItems.length}) — לתשלום מראש
                      </button>
                      {showFuture && futureItems.map(renderLine)}
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-zinc-900 bg-black/30">
            <p className="text-xs font-semibold text-zinc-400">
              שויך <Money value={allocatedTotal} className="text-zinc-200" />
              {leftover > 0 && (
                <>
                  {' '}
                  · יישאר כזכות <Money value={leftover} className="text-amber-400" />
                </>
              )}
              {leftover < 0 && (
                <>
                  {' '}
                  · <span className="text-red-400">החלוקה עוברת את הסכום ב-<Money value={-leftover} /></span>
                </>
              )}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
              >
                ביטול
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold rounded-xl text-xs shadow-lg shadow-amber-500/10 transition-all cursor-pointer disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>{editing ? 'שמור שינויים' : 'רשום תשלום'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
