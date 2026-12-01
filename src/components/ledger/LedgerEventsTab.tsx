'use client'

import { Fragment, useState, type Dispatch, type SetStateAction } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronUp, Edit2, FileText, Plus } from 'lucide-react'
import { overdueColor } from '@/components/ledger/AgingBar'
import Money from '@/components/ledger/Money'
import PaymentStateBadge from '@/components/ledger/PaymentStateBadge'
import { formatDate } from '@/utils/dates'
import { formatPaymentTerms, paymentMethodLabel, type CustomerLedger, type LedgerItem } from '@/utils/ledger'

interface LedgerEventsTabProps {
  ledger: CustomerLedger
  busy: boolean
  onRecordPayment: (orderId: string) => void
  onEditPayment: (paymentId: string) => void
  onInvoice: (items: LedgerItem[]) => void
  /** האירועים שסומנו. נשמרים בדף הכרטסת, כדי שאפשר יהיה להדפיס אותם מ"דף חשבון" */
  selected: Set<string>
  onSelectedChange: Dispatch<SetStateAction<Set<string>>>
}

const smallBadge = 'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap'

/** כל אירוע של הלקוח: כמה חויב, כמה שולם ובאילו תשלומים, מה נשאר ועד מתי */
export default function LedgerEventsTab({
  ledger,
  busy,
  onRecordPayment,
  onEditPayment,
  onInvoice,
  selected,
  onSelectedChange: setSelected,
}: LedgerEventsTabProps) {
  const [filter, setFilter] = useState<'all' | 'open'>('all')
  const [expanded, setExpanded] = useState<string | null>(null)

  const items = [...ledger.items].sort((a, b) => b.eventDate.localeCompare(a.eventDate))
  const visible = filter === 'open' ? items.filter((i) => i.remaining > 0) : items
  const selectedItems = items.filter((i) => selected.has(i.id))
  const selectedTotal = selectedItems.reduce((sum, i) => sum + i.total, 0)
  const allVisibleSelected = visible.length > 0 && visible.every((i) => selected.has(i.id))

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) visible.forEach((i) => next.delete(i.id))
      else visible.forEach((i) => next.add(i.id))
      return next
    })

  if (items.length === 0) {
    return <p className="text-center text-sm text-zinc-500 py-12">ללקוח עדיין אין אירועים (טיוטות לא נכללות בכרטסת).</p>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {([
          { value: 'all', label: `הכל (${items.length})` },
          { value: 'open', label: `פתוחים לתשלום (${items.filter((i) => i.remaining > 0).length})` },
        ] as const).map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => setFilter(opt.value)}
            className={`px-4 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
              filter === opt.value
                ? 'bg-zinc-100 text-zinc-950 border-zinc-100 shadow-sm'
                : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800 hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        ))}

        {selectedItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 sm:mr-auto px-3 py-1.5 bg-zinc-900 border border-zinc-700 rounded-xl">
            <span className="text-xs font-bold text-zinc-300">
              נבחרו {selectedItems.length} · <Money value={selectedTotal} />
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => onInvoice(selectedItems)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold rounded-lg bg-zinc-100 text-zinc-950 border border-zinc-100 hover:bg-white transition-all cursor-pointer disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              סמן חשבונית
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="text-[11px] font-bold text-zinc-500 hover:text-white transition-colors cursor-pointer"
            >
              נקה בחירה
            </button>
            <span className="text-[11px] font-semibold text-zinc-500">להדפסה: &quot;דף חשבון&quot; למעלה</span>
          </div>
        )}
      </div>

      <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold tracking-wider">
                <th className="py-3.5 px-3 w-8">
                  <input
                    type="checkbox"
                    aria-label="בחר את כל האירועים המוצגים"
                    checked={allVisibleSelected}
                    onChange={toggleAll}
                    className="h-4 w-4 accent-zinc-400 cursor-pointer"
                  />
                </th>
                <th className="py-3.5 px-3">אירוע</th>
                <th className="py-3.5 px-3">סכום</th>
                <th className="py-3.5 px-3">שולם</th>
                <th className="py-3.5 px-3">יתרה</th>
                <th className="py-3.5 px-3">מועד לתשלום</th>
                <th className="py-3.5 px-3">מצב</th>
                <th className="py-3.5 px-3">חשבונית</th>
                <th className="py-3.5 px-3 text-left">פעולות</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
              {visible.map((item) => {
                const isExpanded = expanded === item.id
                return (
                  <Fragment key={item.id}>
                    <tr className={`hover:bg-zinc-900/20 transition-colors ${selected.has(item.id) ? 'bg-white/[0.04]' : ''}`}>
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label={`בחר את ${item.name}`}
                          checked={selected.has(item.id)}
                          onChange={() => toggle(item.id)}
                          className="h-4 w-4 accent-zinc-400 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3 min-w-[170px]">
                        <Link href={`/orders/${item.id}`} className="block font-bold text-zinc-100 hover:text-white transition-colors">
                          {item.name}
                        </Link>
                        <span className="block text-xs font-semibold text-zinc-500">{formatDate(item.eventDate)}</span>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {item.passedConfirmed && (
                            <span className={`${smallBadge} bg-zinc-800 text-zinc-100 border-zinc-600`}>עבר ועדיין &apos;מאושר&apos;</span>
                          )}
                          {item.missingInvoice && (
                            <span className={`${smallBadge} bg-zinc-800 text-zinc-100 border-zinc-600`}>חסרה חשבונית</span>
                          )}
                          {item.overAllocated > 0 && (
                            <span className={`${smallBadge} bg-red-500/10 text-red-400 border-red-500/20`}>
                              שויך ביתר <Money value={item.overAllocated} className="mr-1" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <Money value={item.total} />
                      </td>
                      <td className="py-3 px-3">
                        <Money value={item.paid} className={item.paid > 0 ? 'text-zinc-100' : 'text-zinc-600'} />
                      </td>
                      <td className="py-3 px-3">
                        <Money
                          value={item.remaining}
                          className={`font-bold ${item.remaining > 0 ? 'text-zinc-100' : 'text-zinc-600'}`}
                          style={{ color: overdueColor(item.daysOverdue) }}
                        />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="block font-semibold text-zinc-200">{formatDate(item.due.dueDate)}</span>
                        <span className="block text-[11px] font-semibold text-zinc-500">
                          {item.due.manual ? 'מועד ידני' : formatPaymentTerms(item.due.terms)}
                          {item.due.estimated ? ' · משוער' : ''}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <PaymentStateBadge item={item} />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {item.order.invoice_number ? (
                          <>
                            <span className="block font-mono font-semibold text-zinc-200">{item.order.invoice_number}</span>
                            {item.order.invoice_date && (
                              <span className="block text-[11px] font-semibold text-zinc-500">{formatDate(item.order.invoice_date)}</span>
                            )}
                          </>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.remaining > 0 && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onRecordPayment(item.id)}
                              title="רשום תשלום על האירוע"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-zinc-100 text-zinc-950 border border-zinc-100 hover:bg-white transition-all cursor-pointer disabled:opacity-50"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              תשלום
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onInvoice([item])}
                            title="חשבונית לאירוע"
                            className="inline-flex p-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded-lg transition-all cursor-pointer disabled:opacity-50"
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpanded(isExpanded ? null : item.id)}
                            title="התשלומים על האירוע"
                            className="inline-flex p-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded-lg transition-all cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-black/30">
                        <td colSpan={9} className="px-6 py-3">
                          {item.payments.length === 0 ? (
                            <p className="text-xs font-semibold text-zinc-500">עדיין לא שויכו תשלומים לאירוע.</p>
                          ) : (
                            <div className="space-y-1.5">
                              {item.payments.map((p) => {
                                const isLegacy = p.method === 'legacy'
                                return (
                                  <div
                                    key={p.paymentId}
                                    className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 rounded-lg border text-xs ${
                                      isLegacy ? 'border-zinc-600 bg-zinc-900' : 'border-zinc-900 bg-zinc-950'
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
                                          מתוך תשלום של <Money value={p.paymentAmount} />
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
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-sm text-zinc-500">
                    אין אירועים פתוחים לתשלום.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
