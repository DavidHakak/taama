'use client'

import { Fragment } from 'react'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { DateInput } from '@/components/ui/DateInput'
import Money from '@/components/ledger/Money'
import { addDaysIso, formatDate } from '@/utils/dates'
import type { CustomerLedger } from '@/utils/ledger'

export interface LedgerRange {
  from: string
  to: string
}

interface LedgerRowsTabProps {
  ledger: CustomerLedger
  range: LedgerRange
  onRangeChange: (range: LedgerRange) => void
}

/** יתרה: חיובי = הלקוח חייב, שלילי = זכות לטובתו */
function Balance({ value }: { value: number }) {
  if (value < 0) {
    return (
      <span className="inline-flex items-center gap-1">
        <Money value={-value} className="text-emerald-400 font-bold" />
        <span className="text-[11px] font-bold text-emerald-500">זכות</span>
      </span>
    )
  }
  return <Money value={value} className={`font-bold ${value > 0 ? 'text-zinc-100' : 'text-zinc-500'}`} />
}

/** הכרטסת עצמה: חובה, זכות ויתרה מצטברת, בטווח תאריכים עם יתרת פתיחה */
export default function LedgerRowsTab({ ledger, range, onRangeChange }: LedgerRowsTabProps) {
  const { today, rows } = ledger
  const year = today.slice(0, 4)
  const presets: { label: string; range: LedgerRange }[] = [
    { label: 'הכל', range: { from: '', to: '' } },
    { label: 'החודש', range: { from: `${today.slice(0, 7)}-01`, to: '' } },
    { label: '3 חודשים', range: { from: addDaysIso(today, -90), to: '' } },
    { label: 'השנה', range: { from: `${year}-01-01`, to: '' } },
    { label: 'שנה שעברה', range: { from: `${Number(year) - 1}-01-01`, to: `${Number(year) - 1}-12-31` } },
  ]

  const debitSum = rows.reduce((sum, r) => sum + r.debit, 0)
  const creditSum = rows.reduce((sum, r) => sum + r.credit, 0)
  const firstFutureIndex = rows.findIndex((r) => r.isFuture)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const active = p.range.from === range.from && p.range.to === range.to
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => onRangeChange(p.range)}
                className={`px-3 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                  active
                    ? 'bg-zinc-100 text-zinc-950 border-zinc-100 shadow-sm'
                    : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            )
          })}
        </div>
        <div className="flex items-end gap-2">
          <label className="text-xs font-semibold text-zinc-400">
            <span className="block mb-1">מתאריך</span>
            <DateInput
              value={range.from}
              onChange={(e) => onRangeChange({ ...range, from: e.target.value })}
              className="w-36 px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white text-sm font-semibold"
            />
          </label>
          <label className="text-xs font-semibold text-zinc-400">
            <span className="block mb-1">עד תאריך</span>
            <DateInput
              value={range.to}
              onChange={(e) => onRangeChange({ ...range, to: e.target.value })}
              className="w-36 px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white text-sm font-semibold"
            />
          </label>
        </div>
      </div>

      <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold tracking-wider">
                <th className="py-3.5 px-4">תאריך</th>
                <th className="py-3.5 px-4">תנועה</th>
                <th className="py-3.5 px-4">פרטים</th>
                <th className="py-3.5 px-4">חובה</th>
                <th className="py-3.5 px-4">זכות</th>
                <th className="py-3.5 px-4">יתרה</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
              {range.from && (
                <tr className="bg-black/30">
                  <td className="py-3 px-4 font-semibold text-zinc-400 whitespace-nowrap">{formatDate(range.from)}</td>
                  <td className="py-3 px-4 font-bold text-zinc-400" colSpan={4}>
                    יתרת פתיחה
                  </td>
                  <td className="py-3 px-4">
                    <Balance value={ledger.openingBalance} />
                  </td>
                </tr>
              )}
              {rows.map((row, index) => (
                <Fragment key={row.key}>
                  {index === firstFutureIndex && (
                    <tr>
                      <td colSpan={6} className="py-2 px-4 bg-blue-500/5 text-[11px] font-bold text-blue-400">
                        אירועים עתידיים — עוד לא התקיימו
                      </td>
                    </tr>
                  )}
                  <tr className={`hover:bg-zinc-900/20 transition-colors ${row.isFuture ? 'opacity-70' : ''}`}>
                    <td className="py-3 px-4 font-semibold text-zinc-200 whitespace-nowrap">{formatDate(row.date)}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {row.kind === 'order' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-300">
                          <ArrowUpRight className="h-3.5 w-3.5 text-red-400" />
                          אירוע
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-300">
                          <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-400" />
                          תשלום
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 min-w-[200px]">
                      <span className="block font-semibold text-zinc-200">{row.description}</span>
                      <span className="block text-[11px] font-semibold text-zinc-500">{row.detail}</span>
                    </td>
                    <td className="py-3 px-4">{row.debit > 0 ? <Money value={row.debit} /> : <span className="text-zinc-700">—</span>}</td>
                    <td className="py-3 px-4">
                      {row.credit > 0 ? <Money value={row.credit} className="text-emerald-400" /> : <span className="text-zinc-700">—</span>}
                    </td>
                    <td className="py-3 px-4">
                      <Balance value={row.balance} />
                    </td>
                  </tr>
                </Fragment>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-zinc-500">
                    אין תנועות בטווח התאריכים.
                  </td>
                </tr>
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="border-t border-zinc-800 bg-black/40 text-sm">
                  <td className="py-3.5 px-4 font-bold text-zinc-400" colSpan={3}>
                    {range.from || range.to ? 'סה"כ בתקופה · יתרה לסוף התקופה' : 'סה"כ · יתרה כוללת (כולל אירועים עתידיים)'}
                  </td>
                  <td className="py-3.5 px-4">
                    <Money value={debitSum} className="font-bold" />
                  </td>
                  <td className="py-3.5 px-4">
                    <Money value={creditSum} className="font-bold text-emerald-400" />
                  </td>
                  <td className="py-3.5 px-4">
                    <Balance value={ledger.closingBalance} />
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  )
}
