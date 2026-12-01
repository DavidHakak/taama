import { formatDate } from '@/utils/dates'
import { formatMoney } from '@/utils/money'
import { daysLabel, paymentMethodLabel, type CustomerLedger, type LedgerItem, type LedgerPaymentView } from '@/utils/ledger'

// חלקי דף החשבון המודפס: שחור על לבן, טבלאות בגודל A4, וכל אירוע או תשלום לא נחתך בין עמודים.
// שורת הסה"כ היא שורה רגילה בסוף הטבלה ולא tfoot, כי Chrome חוזר על tfoot בתחתית כל עמוד מודפס

const th = 'py-2 pl-2 font-bold'

/** סכום בטבלה: ltr כדי שסימן השקל יישאר במקומו */
export function Amount({ value, strong = false }: { value: number; strong?: boolean }) {
  return (
    <span dir="ltr" className={`font-mono tabular-nums whitespace-nowrap ${strong ? 'font-bold' : ''}`}>
      {formatMoney(value)}
    </span>
  )
}

/** יתרה: שלילית מוצגת כזכות לטובת הלקוח */
export function BalanceAmount({ value, strong = false }: { value: number; strong?: boolean }) {
  if (value < 0) {
    return (
      <span className="whitespace-nowrap">
        זכות <Amount value={-value} strong={strong} />
      </span>
    )
  }
  return <Amount value={value} strong={strong} />
}

/** אמצעי התשלום והאסמכתא. תשלום שנרשם אוטומטית לפני שהייתה כרטסת הוא בלי אמצעי ובתאריך משוער */
function paymentText(method: string, reference: string | null | undefined): string {
  if (method === 'legacy') return 'לא צוין (תאריך משוער)'
  return [paymentMethodLabel(method), reference].filter(Boolean).join(' · ')
}

/** מצב התשלום של אירוע במילים מלאות, כולל בכמה תשלומים שולם */
export function printedState(item: LedgerItem): string {
  const inParts = item.payments.length > 1 ? ` ב-${item.payments.length} תשלומים` : ''
  switch (item.state) {
    case 'paid':
      return `שולם במלואו${inParts}`
    case 'prepaid':
      return `שולם מראש${inParts}`
    case 'partial':
      return `${item.isFuture ? 'אירוע עתידי · ' : ''}שולם חלקית${inParts}`
    case 'overdue':
      return `באיחור ${daysLabel(item.daysOverdue)}${item.paid > 0 ? ` · שולם חלקית${inParts}` : ''}`
    case 'future':
      return 'אירוע עתידי · טרם שולם'
    default:
      return 'טרם שולם'
  }
}

/** כל אירוע בשורה, ומתחתיו כל תשלום ששולם עליו: מתי, באיזה אמצעי, כמה, והאם זה חלק מתשלום גדול יותר */
export function EventsDetailTable({ items }: { items: LedgerItem[] }) {
  const total = items.reduce((sum, i) => sum + i.total, 0)
  const paid = items.reduce((sum, i) => sum + i.paid, 0)
  const remaining = items.reduce((sum, i) => sum + i.remaining, 0)

  return (
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr className="border-b-2 border-black text-right">
          <th className={th}>תאריך</th>
          <th className={`${th} w-[40%]`}>אירוע ותשלומים</th>
          <th className={th}>סכום</th>
          <th className={th}>שולם</th>
          <th className={th}>יתרה</th>
          <th className="py-2 font-bold">מצב</th>
        </tr>
      </thead>
      {items.map((item) => (
        <tbody key={item.id} className="break-inside-avoid border-b border-black/30">
          <tr className="align-top">
            <td className="pt-2.5 pb-1 pl-2 whitespace-nowrap font-bold">{formatDate(item.eventDate)}</td>
            <td className="pt-2.5 pb-1 pl-2">
              <span className="font-bold">{item.name}</span>
              <span className="block text-[10px] font-semibold text-black/60">
                {[
                  item.order.invoice_number ? `חשבונית ${item.order.invoice_number}` : null,
                  `לתשלום עד ${formatDate(item.due.dueDate)}${item.due.estimated ? ' (משוער)' : ''}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </td>
            <td className="pt-2.5 pb-1 pl-2">
              <Amount value={item.total} />
            </td>
            <td className="pt-2.5 pb-1 pl-2">
              <Amount value={item.paid} />
            </td>
            <td className="pt-2.5 pb-1 pl-2">
              <Amount value={item.remaining} strong />
            </td>
            <td className={`pt-2.5 pb-1 ${item.state === 'overdue' ? 'font-black' : 'font-semibold'}`}>{printedState(item)}</td>
          </tr>
          {item.payments.map((p, index) => (
            <tr key={p.paymentId} className="text-black/75">
              <td />
              <td className={`pl-2 ${index === item.payments.length - 1 ? 'pb-2.5' : 'pb-1'}`}>
                <span className="block border-r-2 border-black/25 pr-2">
                  תשלום מ-{formatDate(p.paymentDate)}
                  {p.method === 'legacy' ? ' (תאריך משוער)' : ` · ${paymentText(p.method, p.reference)}`}
                  {p.amount !== p.paymentAmount && (
                    <span className="block text-[10px] text-black/55">
                      חלק מתשלום של <Amount value={p.paymentAmount} /> שהתחלק בין כמה אירועים
                    </span>
                  )}
                </span>
              </td>
              <td />
              <td className="pl-2 align-top">
                <Amount value={p.amount} />
              </td>
              <td colSpan={2} />
            </tr>
          ))}
          {item.payments.length === 0 && item.remaining > 0 && (
            <tr className="text-black/55">
              <td />
              <td colSpan={5} className="pb-2.5 pl-2">
                <span className="block border-r-2 border-black/25 pr-2">עדיין לא התקבל תשלום על האירוע</span>
              </td>
            </tr>
          )}
        </tbody>
      ))}
      <tbody className="break-inside-avoid">
        <tr className="border-t-2 border-black font-bold">
          <td className="py-2" colSpan={2}>
            סה&quot;כ {items.length === 1 ? 'אירוע אחד' : `${items.length} אירועים`}
          </td>
          <td className="py-2 pl-2">
            <Amount value={total} strong />
          </td>
          <td className="py-2 pl-2">
            <Amount value={paid} strong />
          </td>
          <td className="py-2 pl-2">
            <Amount value={remaining} strong />
          </td>
          <td />
        </tr>
      </tbody>
    </table>
  )
}

/** כל תשלום: מתי, כמה, באיזה אמצעי, הקבלה, ועל אילו אירועים התחלק (ומה נשאר כזכות) */
export function PaymentsDetailTable({ payments }: { payments: LedgerPaymentView[] }) {
  const total = payments.reduce((sum, p) => sum + p.amount, 0)
  const unallocated = payments.reduce((sum, p) => sum + p.unallocated, 0)

  return (
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr className="border-b-2 border-black text-right">
          <th className={th}>תאריך</th>
          <th className={th}>סכום</th>
          <th className={th}>אמצעי ופרטים</th>
          <th className={th}>קבלה</th>
          <th className="py-2 font-bold">שולם על</th>
        </tr>
      </thead>
      <tbody>
        {payments.map((view) => {
          const p = view.payment
          const details = [
            view.method === 'credit_card' && p.installments && p.installments > 1 ? `${p.installments} תשלומים בכרטיס` : null,
            view.method === 'check' && p.check_due_date ? `לפירעון ${formatDate(p.check_due_date)}` : null,
          ].filter(Boolean)
          return (
            <tr key={view.id} className="border-b border-black/15 break-inside-avoid align-top">
              <td className="py-2 pl-2 whitespace-nowrap font-semibold">{formatDate(view.date)}</td>
              <td className="py-2 pl-2">
                <Amount value={view.amount} strong />
              </td>
              <td className="py-2 pl-2">
                {paymentText(view.method, p.reference)}
                {details.length > 0 && <span className="block text-[10px] text-black/60">{details.join(' · ')}</span>}
              </td>
              <td className="py-2 pl-2 font-mono">{p.receipt_number ?? '—'}</td>
              <td className="py-2 min-w-[45%]">
                <div className="space-y-0.5">
                  {view.allocations.map((a) => (
                    <div key={a.orderId} className="flex items-baseline justify-between gap-3">
                      <span>
                        {a.orderName} · {formatDate(a.eventDate)}
                      </span>
                      <Amount value={a.amount} />
                    </div>
                  ))}
                  {view.unallocated > 0 && (
                    <div className="flex items-baseline justify-between gap-3 font-semibold">
                      <span>לא שויך לאירוע · זכות ללקוח</span>
                      <Amount value={view.unallocated} />
                    </div>
                  )}
                </div>
              </td>
            </tr>
          )
        })}
        <tr className="border-t-2 border-black font-bold break-inside-avoid">
          <td className="py-2">סה&quot;כ</td>
          <td className="py-2 pl-2">
            <Amount value={total} strong />
          </td>
          <td className="py-2" colSpan={3}>
            {payments.length === 1 ? 'תשלום אחד' : `${payments.length} תשלומים`}
            {unallocated > 0 && (
              <>
                {' '}
                · מתוכם לא שויך לאירוע <Amount value={unallocated} />
              </>
            )}
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/** תנועות הכרטסת: חובה, זכות ויתרה מצטברת, עם יתרת פתיחה כשיש תאריך התחלה */
export function MovementsTable({ ledger, from, ranged }: { ledger: CustomerLedger; from: string; ranged: boolean }) {
  const legacyIds = new Set(ledger.payments.filter((p) => p.isLegacy).map((p) => p.id))
  return (
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr className="border-b-2 border-black text-right">
          <th className={th}>תאריך</th>
          <th className={th}>פרטים</th>
          <th className={th}>חובה</th>
          <th className={th}>זכות</th>
          <th className="py-2 font-bold">יתרה</th>
        </tr>
      </thead>
      <tbody>
        {from && (
          <tr className="border-b border-black/15">
            <td className="py-2 pl-2">{formatDate(from)}</td>
            <td className="py-2 pl-2 font-bold" colSpan={3}>
              יתרת פתיחה
            </td>
            <td className="py-2">
              <BalanceAmount value={ledger.openingBalance} strong />
            </td>
          </tr>
        )}
        {ledger.rows.map((r) => (
          <tr key={r.key} className="border-b border-black/15 break-inside-avoid">
            <td className="py-2 pl-2 whitespace-nowrap">{formatDate(r.date)}</td>
            <td className="py-2 pl-2">
              <span className="font-semibold">
                {r.kind === 'order' ? r.description : legacyIds.has(r.refId) ? 'תשלום (תאריך משוער)' : `תשלום · ${r.description}`}
              </span>
              {r.isFuture && <span className="text-black/60"> · אירוע עתידי</span>}
              <span className="block text-[10px] text-black/60">{r.detail}</span>
            </td>
            <td className="py-2 pl-2">{r.debit > 0 ? <Amount value={r.debit} /> : ''}</td>
            <td className="py-2 pl-2">{r.credit > 0 ? <Amount value={r.credit} /> : ''}</td>
            <td className="py-2">
              <BalanceAmount value={r.balance} />
            </td>
          </tr>
        ))}
        <tr className="border-t-2 border-black font-bold break-inside-avoid">
          <td className="py-2" colSpan={4}>
            {ranged ? 'יתרה לסוף התקופה' : 'יתרה כוללת (כולל אירועים עתידיים)'}
          </td>
          <td className="py-2">
            <BalanceAmount value={ledger.closingBalance} strong />
          </td>
        </tr>
      </tbody>
    </table>
  )
}
