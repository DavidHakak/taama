'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, HandCoins } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import Money from '@/components/ledger/Money'
import { fetchAllLedgerData, ledgerFor, type LedgerCustomerRow } from '@/components/ledger/ledgerData'
import { endOfMonthIso, todayIso } from '@/utils/dates'

/** כרטיס "גבייה" בלוח הבקרה: כמה פתוח, כמה באיחור, וכמה צפוי להיכנס עד סוף החודש */
export default function CollectionsCard() {
  const supabase = createClient()
  const today = todayIso()
  const [rows, setRows] = useState<LedgerCustomerRow[] | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchAllLedgerData(supabase)
      .then((data) => {
        if (!cancelled) setRows(data)
      })
      .catch((err: unknown) => console.error('Error loading collections:', err))
    return () => {
      cancelled = true
    }
  }, [supabase])

  const totals = useMemo(() => {
    if (!rows) return null
    const monthEnd = endOfMonthIso(today)
    let open = 0
    let overdue = 0
    let thisMonth = 0
    let overdueCustomers = 0
    for (const row of rows) {
      const ledger = ledgerFor(row, { today })
      open += ledger.summary.netBalance > 0 ? ledger.summary.netBalance : 0
      overdue += ledger.summary.overdue
      if (ledger.summary.overdue > 0) overdueCustomers += 1
      for (const item of ledger.items) {
        if (item.remaining > 0 && item.due.dueDate >= today && item.due.dueDate <= monthEnd) thisMonth += item.remaining
      }
    }
    return { open, overdue, thisMonth, overdueCustomers }
  }, [rows, today])

  if (!totals || (totals.open <= 0 && totals.thisMonth <= 0)) return null

  return (
    <Link
      href="/reports/receivables"
      className="group flex flex-wrap items-center gap-x-8 gap-y-3 bg-zinc-950 border border-zinc-900 hover:border-zinc-800 rounded-2xl p-5 shadow-xl text-right transition-all"
    >
      <span className="flex items-center gap-2 text-sm font-bold text-amber-400">
        <HandCoins className="h-5 w-5" />
        גבייה
      </span>
      <span>
        <span className="block text-xs font-semibold text-zinc-500">פתוח לגבייה</span>
        <Money value={totals.open} className="text-lg font-black text-zinc-100" />
      </span>
      <span>
        <span className="block text-xs font-semibold text-zinc-500">
          באיחור{totals.overdueCustomers > 0 ? ` · ${totals.overdueCustomers} לקוחות` : ''}
        </span>
        <Money value={totals.overdue} className={`text-lg font-black ${totals.overdue > 0 ? 'text-red-400' : 'text-zinc-100'}`} />
      </span>
      <span>
        <span className="block text-xs font-semibold text-zinc-500">צפוי להיכנס עד סוף החודש</span>
        <Money value={totals.thisMonth} className="text-lg font-black text-zinc-100" />
      </span>
      <span className="mr-auto inline-flex items-center gap-1 text-xs font-bold text-zinc-400 group-hover:text-amber-400 transition-colors">
        לדוח חובות וגבייה
        <ArrowLeft className="h-4 w-4" />
      </span>
    </Link>
  )
}
