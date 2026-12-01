'use client'

import { Edit2, Trash2 } from 'lucide-react'
import Money from '@/components/ledger/Money'
import { formatDate } from '@/utils/dates'
import { paymentMethodLabel, type CustomerLedger, type LedgerPaymentView } from '@/utils/ledger'

interface LedgerPaymentsTabProps {
  ledger: CustomerLedger
  busy: boolean
  onEdit: (paymentId: string) => void
  onDelete: (payment: LedgerPaymentView) => void
}

const smallBadge = 'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap'

/** כל התשלומים של הלקוח: מתי, כמה, באיזה אמצעי, ועל אילו אירועים התחלקו */
export default function LedgerPaymentsTab({ ledger, busy, onEdit, onDelete }: LedgerPaymentsTabProps) {
  const payments = [...ledger.payments].sort((a, b) => b.date.localeCompare(a.date))

  if (payments.length === 0) {
    return <p className="text-center text-sm text-zinc-500 py-12">עדיין לא נרשמו תשלומים מהלקוח.</p>
  }

  return (
    <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-right border-collapse">
          <thead>
            <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold tracking-wider">
              <th className="py-3.5 px-4">תאריך</th>
              <th className="py-3.5 px-4">סכום</th>
              <th className="py-3.5 px-4">אמצעי ופרטים</th>
              <th className="py-3.5 px-4">קבלה</th>
              <th className="py-3.5 px-4">שויך לאירועים</th>
              <th className="py-3.5 px-4">לא שויך</th>
              <th className="py-3.5 px-4 text-left">פעולות</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
            {payments.map((view) => {
              const p = view.payment
              const details = [
                p.reference,
                view.method === 'credit_card' && p.installments && p.installments > 1 ? `${p.installments} תשלומים` : null,
                view.method === 'check' && p.check_due_date ? `לפירעון ${formatDate(p.check_due_date)}` : null,
              ].filter(Boolean)
              return (
                <tr key={view.id} className="hover:bg-zinc-900/20 transition-colors align-top">
                  <td className="py-3 px-4 font-semibold text-zinc-200 whitespace-nowrap">{formatDate(view.date)}</td>
                  <td className="py-3 px-4">
                    <Money value={view.amount} className="font-bold text-emerald-400" />
                  </td>
                  <td className="py-3 px-4 min-w-[150px]">
                    <span className="block font-semibold text-zinc-200">{paymentMethodLabel(view.method)}</span>
                    {details.length > 0 && <span className="block text-[11px] font-semibold text-zinc-500">{details.join(' · ')}</span>}
                    <div className="flex flex-wrap gap-1 mt-1">
                      {view.isLegacy && (
                        <span className={`${smallBadge} bg-amber-500/10 text-amber-400 border-amber-500/20`}>
                          נרשם אוטומטית · לעדכן פרטים
                        </span>
                      )}
                      {view.isPendingCheck && (
                        <span className={`${smallBadge} bg-blue-500/10 text-blue-400 border-blue-500/20`}>צ&apos;ק שטרם נפרע</span>
                      )}
                    </div>
                    {p.notes && <span className="block text-[11px] text-zinc-500 mt-1 max-w-xs">{p.notes}</span>}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {p.receipt_number ? (
                      <span className="font-mono font-semibold text-zinc-200">{p.receipt_number}</span>
                    ) : view.missingReceipt ? (
                      <span className={`${smallBadge} bg-amber-500/10 text-amber-400 border-amber-500/20`}>חסרה קבלה</span>
                    ) : (
                      <span className="text-zinc-600">—</span>
                    )}
                  </td>
                  <td className="py-3 px-4 min-w-[200px]">
                    {view.allocations.length === 0 ? (
                      <span className="text-zinc-600">—</span>
                    ) : (
                      <div className="space-y-0.5">
                        {view.allocations.map((a) => (
                          <span key={a.orderId} className="flex items-center justify-between gap-3 text-xs">
                            <span className="font-semibold text-zinc-300 truncate">
                              {a.orderName} · {formatDate(a.eventDate)}
                            </span>
                            <Money value={a.amount} className="text-zinc-400" />
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    {view.unallocated > 0 ? (
                      <Money value={view.unallocated} className="font-bold text-amber-400" />
                    ) : (
                      <span className="text-zinc-600">—</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-left whitespace-nowrap">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onEdit(view.id)}
                        title="ערוך תשלום"
                        className="inline-flex p-2 bg-zinc-900 hover:bg-amber-500/10 text-zinc-400 hover:text-amber-400 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDelete(view)}
                        title="מחק תשלום"
                        className="inline-flex p-2 bg-zinc-900 hover:bg-red-500/10 text-zinc-400 hover:text-red-400 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
