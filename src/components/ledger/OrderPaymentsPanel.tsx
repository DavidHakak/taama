'use client'

import Link from 'next/link'
import { BookOpenText, Edit2, FileText, Loader2, TriangleAlert, Wallet } from 'lucide-react'
import { overdueColor } from '@/components/ledger/AgingBar'
import Money from '@/components/ledger/Money'
import PaymentStateBadge from '@/components/ledger/PaymentStateBadge'
import { formatDate } from '@/utils/dates'
import { formatPaymentTerms, paymentMethodLabel, type LedgerItem } from '@/utils/ledger'

interface OrderPaymentsPanelProps {
  /** האירוע כפי שהוא בכרטסת (מהמסד), או null כשהכרטסת עוד נטענת / האירוע טיוטה */
  item: LedgerItem | null
  loadingLedger: boolean
  isDraft: boolean
  customerId: string
  /** סה"כ לתשלום לפי הטופס, באגורות — כדי להזהיר כשיש שינוי שעוד לא נשמר */
  liveTotal: number
  busy: boolean
  onRecordPayment: () => void
  /** עריכת תשלום קיים: תאריך, אמצעי, אסמכתא, מספר קבלה, סכום */
  onEditPayment: (paymentId: string) => void
  onInvoice: () => void
}

/** מקטע "תשלומים וחשבונית" בעורך האירוע: מה חויב, מה שולם ובאילו תשלומים, ומה נשאר */
export default function OrderPaymentsPanel({
  item,
  loadingLedger,
  isDraft,
  customerId,
  liveTotal,
  busy,
  onRecordPayment,
  onEditPayment,
  onInvoice,
}: OrderPaymentsPanelProps) {
  if (isDraft && !item) {
    return (
      <p className="text-xs font-semibold text-zinc-500">
        טיוטה לא נכנסת לכרטסת. כשהאירוע יאושר אפשר יהיה לרשום עליו תשלומים.
      </p>
    )
  }

  if (!item) {
    return loadingLedger ? (
      <div className="flex items-center gap-2 text-xs text-zinc-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        טוען את מצב התשלום...
      </div>
    ) : (
      <p className="text-xs font-semibold text-zinc-500">לא נמצא מצב תשלום לאירוע. בדוק שהאירוע שמור ומשויך ללקוח.</p>
    )
  }

  const unsavedTotal = liveTotal !== item.total
  const legacyCount = item.payments.filter((p) => p.method === 'legacy').length

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div>
          <span className="block text-[11px] font-semibold text-zinc-500">לחיוב</span>
          <Money value={item.total} className="text-base font-black text-zinc-100" />
        </div>
        <div>
          <span className="block text-[11px] font-semibold text-zinc-500">שולם</span>
          <Money value={item.paid} className="text-base font-black text-zinc-100" />
        </div>
        <div>
          <span className="block text-[11px] font-semibold text-zinc-500">נותר</span>
          <Money
            value={item.remaining}
            className="text-base font-black text-zinc-100"
            style={{ color: overdueColor(item.daysOverdue) }}
          />
        </div>
        <div>
          <span className="block text-[11px] font-semibold text-zinc-500">מועד לתשלום</span>
          <span className="block text-sm font-bold text-zinc-200">{formatDate(item.due.dueDate)}</span>
          <span className="block text-[11px] font-semibold text-zinc-500">
            {item.due.manual ? 'מועד ידני' : formatPaymentTerms(item.due.terms)}
            {item.due.estimated ? ' · משוער' : ''}
          </span>
        </div>
        <div>
          <span className="block text-[11px] font-semibold text-zinc-500 mb-1">מצב</span>
          <PaymentStateBadge item={item} />
        </div>
      </div>

      {unsavedTotal && (
        <p className="flex items-start gap-2 p-3 bg-zinc-900 border border-zinc-700 rounded-xl text-[11px] font-semibold text-zinc-100">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          <span>
            בטופס יש סכום אחר (<Money value={liveTotal} />) שעוד לא נשמר. הכרטסת תתעדכן בשמירת האירוע.
          </span>
        </p>
      )}

      {legacyCount > 0 && (
        <p className="flex items-start gap-2 p-3 bg-zinc-900/40 border border-zinc-800 rounded-xl text-[11px] font-semibold text-zinc-300">
          <TriangleAlert className="h-4 w-4 shrink-0 text-zinc-200" />
          <span>
            האירוע סומן כשולם לפני שהייתה כרטסת, ולכן התשלום עליו נרשם אוטומטית — בתאריך משוער ובלי אמצעי תשלום. לחץ על
            &quot;עדכן פרטים&quot; והזן את התאריך, האמצעי והסכום האמיתיים. אם שולם בכמה תשלומים, הקטן את הסכום לתשלום הראשון,
            והאירוע ייפתח לרישום התשלום הבא.
          </span>
        </p>
      )}

      <div className="space-y-1.5">
        <span className="block text-[11px] font-semibold text-zinc-500">תשלומים על האירוע</span>
        {item.payments.length === 0 ? (
          <p className="text-xs font-semibold text-zinc-600">עדיין לא שויכו תשלומים.</p>
        ) : (
          item.payments.map((p) => {
            const isLegacy = p.method === 'legacy'
            return (
              <div
                key={p.paymentId}
                className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 rounded-lg border text-xs ${
                  isLegacy ? 'border-zinc-600 bg-zinc-900' : 'border-zinc-900 bg-black/40'
                }`}
              >
                <span className="font-bold text-zinc-200">{formatDate(p.paymentDate)}</span>
                <span className="font-semibold text-zinc-400">
                  {isLegacy ? 'נרשם אוטומטית · פרטים לא הוזנו' : paymentMethodLabel(p.method)}
                  {p.reference ? ` · ${p.reference}` : ''}
                </span>
                <span className="font-semibold text-zinc-400 mr-auto">
                  <Money value={p.amount} className="text-zinc-100 font-bold" />
                  {p.amount !== p.paymentAmount && (
                    <>
                      {' '}
                      מתוך <Money value={p.paymentAmount} />
                    </>
                  )}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onEditPayment(p.paymentId)}
                  title="עריכת פרטי התשלום"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
                    isLegacy
                      ? 'bg-zinc-100 text-zinc-950 border border-zinc-100 hover:bg-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  {isLegacy ? 'עדכן פרטים' : 'ערוך'}
                </button>
              </div>
            )
          })
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-zinc-400 ml-auto">
          {item.order.invoice_number ? (
            <>
              חשבונית <span className="font-mono text-zinc-200">{item.order.invoice_number}</span>
              {item.order.invoice_date ? ` מ-${formatDate(item.order.invoice_date)}` : ''}
            </>
          ) : (
            'עוד לא הוזנה חשבונית'
          )}
        </span>
        {item.remaining > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onRecordPayment}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-zinc-100 text-zinc-950 border border-zinc-100 hover:bg-white transition-all cursor-pointer disabled:opacity-50"
          >
            <Wallet className="h-4 w-4" />
            רשום תשלום
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onInvoice}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-zinc-950 border border-zinc-900 hover:border-zinc-800 text-zinc-300 hover:text-white transition-all cursor-pointer disabled:opacity-50"
        >
          <FileText className="h-4 w-4" />
          {item.order.invoice_number ? 'עדכן חשבונית' : 'הזן חשבונית'}
        </button>
        <Link
          href={`/customers/${customerId}`}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-zinc-950 border border-zinc-900 hover:border-zinc-800 text-zinc-300 hover:text-white transition-all"
        >
          <BookOpenText className="h-4 w-4" />
          לכרטסת הלקוח
        </Link>
      </div>
    </div>
  )
}
