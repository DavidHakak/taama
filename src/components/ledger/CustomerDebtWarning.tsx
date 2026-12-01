import Link from 'next/link'
import { ShieldAlert, TriangleAlert } from 'lucide-react'
import Money from '@/components/ledger/Money'
import { toAgorot } from '@/utils/money'
import { daysLabel, type CustomerLedger } from '@/utils/ledger'

interface CustomerDebtWarningProps {
  ledger: CustomerLedger | null
  customerId: string
  creditLimit: number | string | null | undefined
  /** האירוע שבעריכה (לא נספר פעמיים) */
  orderId?: string
  /** סה"כ לתשלום של האירוע לפי הטופס, באגורות */
  thisOrderTotal: number
}

/**
 * אזהרה בבחירת לקוח להזמנה: חוב באיחור, או חריגה ממסגרת האשראי כשמוסיפים את האירוע.
 * לא חוסמת שמירה — רק מסמנת.
 */
export default function CustomerDebtWarning({
  ledger,
  customerId,
  creditLimit,
  orderId,
  thisOrderTotal,
}: CustomerDebtWarningProps) {
  if (!ledger) return null

  const others = ledger.items.filter((i) => i.id !== orderId)
  const overdue = others.filter((i) => i.state === 'overdue')
  const overdueTotal = overdue.reduce((sum, i) => sum + i.remaining, 0)
  const oldest = overdue.reduce((max, i) => Math.max(max, i.daysOverdue), 0)

  const thisPaid = ledger.items.find((i) => i.id === orderId)?.paid ?? 0
  const otherOpen = others.reduce((sum, i) => sum + i.remaining, 0) - ledger.summary.unallocatedCredit
  const exposure = otherOpen + Math.max(thisOrderTotal - thisPaid, 0)
  const limit = creditLimit === null || creditLimit === undefined || creditLimit === '' ? null : toAgorot(creditLimit)
  const overLimit = limit !== null && exposure > limit

  if (overdueTotal <= 0 && !overLimit) return null

  return (
    <div className="mt-2 space-y-2">
      {overdueTotal > 0 && (
        <div className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-semibold text-red-300">
          <TriangleAlert className="h-4 w-4 shrink-0 text-red-400" />
          <span className="flex-1">
            ללקוח חוב באיחור של <Money value={overdueTotal} /> על {overdue.length === 1 ? 'אירוע אחד' : `${overdue.length} אירועים`} (הוותיק:{' '}
            {daysLabel(oldest)}).
          </span>
          <Link href={`/customers/${customerId}`} className="shrink-0 font-bold underline hover:text-white">
            לכרטסת
          </Link>
        </div>
      )}
      {overLimit && limit !== null && (
        <div className="flex items-start gap-2 p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs font-semibold text-amber-300">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
          <span className="flex-1">
            חריגה ממסגרת האשראי (<Money value={limit} whole />): פתוח לתשלום <Money value={exposure} whole /> כולל האירוע הזה.
          </span>
        </div>
      )}
    </div>
  )
}
