'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertCircle, ChevronLeft, HandCoins, Loader2, Plus } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { useCustomDialogs } from '@/hooks/useCustomDialogs'
import AgingBar from '@/components/ledger/AgingBar'
import ForecastChart from '@/components/ledger/ForecastChart'
import Money from '@/components/ledger/Money'
import PaymentStateBadge from '@/components/ledger/PaymentStateBadge'
import RecordPaymentModal, { type SavedPaymentResult } from '@/components/ledger/RecordPaymentModal'
import { errorMessage, fetchAllLedgerData, ledgerFor, type LedgerCustomerRow } from '@/components/ledger/ledgerData'
import { formatDate, todayIso } from '@/utils/dates'
import {
  collectionsForecast,
  daysLabel,
  paymentMethodLabel,
  type AgingBuckets,
  type CustomerLedger,
  type LedgerItem,
} from '@/utils/ledger'

type Tab = 'customers' | 'events' | 'forecast' | 'todo'

const TABS: { value: Tab; label: string }[] = [
  { value: 'customers', label: 'גיול לפי לקוח' },
  { value: 'events', label: 'אירועים פתוחים' },
  { value: 'forecast', label: 'תחזית גבייה' },
  { value: 'todo', label: 'לטיפול' },
]

const th = 'py-3.5 px-4'
const emptyAging = (): AgingBuckets => ({ notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0 })

function StatCard({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4">
      <span className="block text-xs font-semibold text-zinc-500 mb-1.5">{label}</span>
      <div className="text-xl font-black text-zinc-100">{children}</div>
      {sub && <div className="text-[11px] font-semibold text-zinc-500 mt-1">{sub}</div>}
    </div>
  )
}

/** חובות וגבייה: מי חייב, כמה ומתי, מה צפוי להיכנס, ומה מחכה לטיפול */
export default function ReceivablesReport() {
  const router = useRouter()
  const supabase = createClient()
  const { showAlert, CustomDialogs } = useCustomDialogs()
  const today = todayIso()

  const [rows, setRows] = useState<LedgerCustomerRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('customers')
  const [payFor, setPayFor] = useState<{ customerId: string; orderId: string } | null>(null)

  const fetchRows = useCallback(() => fetchAllLedgerData(supabase), [supabase])

  useEffect(() => {
    let cancelled = false
    fetchRows()
      .then((data) => {
        if (!cancelled) setRows(data)
      })
      .catch((err: unknown) => {
        console.error('Error loading receivables:', err)
        if (!cancelled) setError(errorMessage(err, 'שגיאה בטעינת הדוח'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [fetchRows])

  const ledgers = useMemo(() => rows.map((row) => ledgerFor(row, { today })), [rows, today])

  const totals = useMemo(() => {
    const aging = emptyAging()
    let open = 0
    let overdue = 0
    let dueSoon = 0
    let credit = 0
    let checks = 0
    let customersOwing = 0
    for (const { summary } of ledgers) {
      open += summary.openBalance
      overdue += summary.overdue
      dueSoon += summary.dueSoon
      credit += summary.unallocatedCredit
      checks += summary.pendingChecks
      if (summary.netBalance > 0) customersOwing += 1
      for (const key of Object.keys(aging) as (keyof AgingBuckets)[]) aging[key] += summary.aging[key]
    }
    return { aging, open, overdue, dueSoon, credit, checks, customersOwing }
  }, [ledgers])

  const customerRows = ledgers
    .filter((l) => l.summary.openBalance > 0 || l.summary.unallocatedCredit > 0)
    .sort((a, b) => b.summary.overdue - a.summary.overdue || b.summary.openBalance - a.summary.openBalance)

  const openEvents = ledgers
    .flatMap((l) => l.items.filter((i) => i.remaining > 0).map((item) => ({ ledger: l, item })))
    .sort((a, b) => a.item.due.dueDate.localeCompare(b.item.due.dueDate))

  const forecast = useMemo(() => collectionsForecast(ledgers, today, 6), [ledgers, today])

  const todo = {
    missingInvoice: ledgers.flatMap((l) => l.items.filter((i) => i.missingInvoice).map((item) => ({ ledger: l, item }))),
    passedConfirmed: ledgers.flatMap((l) => l.items.filter((i) => i.passedConfirmed).map((item) => ({ ledger: l, item }))),
    missingReceipt: ledgers.flatMap((l) => l.payments.filter((p) => p.missingReceipt).map((payment) => ({ ledger: l, payment }))),
  }
  const todoCount = todo.missingInvoice.length + todo.passedConfirmed.length + todo.missingReceipt.length

  const payLedger: CustomerLedger | undefined = payFor ? ledgers.find((l) => l.customer.id === payFor.customerId) : undefined

  const handlePaymentSaved = async (result: SavedPaymentResult) => {
    setPayFor(null)
    try {
      setBusy(true)
      setRows(await fetchRows())
      router.refresh()
      const paid = result.orders.filter((o) => o.status === 'Paid').length
      showAlert(paid > 0 ? `התשלום נשמר. ${paid === 1 ? 'אירוע אחד סומן' : `${paid} אירועים סומנו`} כ'שולם'.` : 'התשלום נשמר.', 'הצלחה', 'success')
    } catch (err: unknown) {
      showAlert(errorMessage(err, 'שגיאה ברענון הדוח'), 'שגיאה', 'error')
    } finally {
      setBusy(false)
    }
  }

  const eventRow = ({ ledger, item }: { ledger: CustomerLedger; item: LedgerItem }) => (
    <tr key={item.id} className={`hover:bg-zinc-900/20 transition-colors ${item.isFuture && item.state !== 'overdue' ? 'opacity-70' : ''}`}>
      <td className="py-3 px-4">
        <Link href={`/customers/${ledger.customer.id}`} className="font-bold text-zinc-100 hover:text-amber-400 transition-colors">
          {ledger.customer.name}
        </Link>
      </td>
      <td className="py-3 px-4 min-w-[160px]">
        <Link href={`/orders/${item.id}`} className="block font-semibold text-zinc-200 hover:text-amber-400 transition-colors">
          {item.name}
        </Link>
        <span className="block text-xs text-zinc-500">{formatDate(item.eventDate)}</span>
      </td>
      <td className="py-3 px-4">
        <Money value={item.remaining} className={`font-bold ${item.state === 'overdue' ? 'text-red-400' : 'text-zinc-100'}`} />
        {item.paid > 0 && (
          <span className="block text-[11px] text-zinc-500">
            מתוך <Money value={item.total} />
          </span>
        )}
      </td>
      <td className="py-3 px-4 whitespace-nowrap">
        <span className="font-semibold text-zinc-200">{formatDate(item.due.dueDate)}</span>
        {item.due.estimated && <span className="block text-[11px] text-zinc-500">משוער</span>}
      </td>
      <td className="py-3 px-4">
        <PaymentStateBadge item={item} />
      </td>
      <td className="py-3 px-4 text-left">
        <button
          type="button"
          disabled={busy}
          onClick={() => setPayFor({ customerId: ledger.customer.id, orderId: item.id })}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-all cursor-pointer disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          תשלום
        </button>
      </td>
    </tr>
  )

  return (
    <div className="space-y-6 text-right" dir="rtl">
      <div>
        <h1 className="text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
          <HandCoins className="h-8 w-8 text-amber-500" />
          חובות וגבייה
        </h1>
        <p className="text-zinc-400 text-sm mt-1">מי חייב, כמה, מאיזה אירוע ומתי — וכמה כסף צפוי להיכנס בחודשים הקרובים.</p>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">{error}</p>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-24">
          <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
          <p className="text-zinc-400 text-sm">טוען את הדוח...</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <StatCard label="פתוח לגבייה" sub={`${totals.customersOwing} לקוחות עם יתרה`}>
              <Money value={totals.open} />
            </StatCard>
            <StatCard label="באיחור">
              <Money value={totals.overdue} className={totals.overdue > 0 ? 'text-red-400' : ''} />
            </StatCard>
            <StatCard label="לתשלום ב-30 הימים הקרובים">
              <Money value={totals.dueSoon} />
            </StatCard>
            <StatCard label="זכות לקוחות שלא שויכה">
              <Money value={totals.credit} />
            </StatCard>
            <StatCard label="צ'קים שטרם נפרעו">
              <Money value={totals.checks} />
            </StatCard>
          </div>

          {totals.open > 0 && (
            <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4 space-y-3">
              <span className="block text-xs font-semibold text-zinc-500">גיול כל היתרות הפתוחות</span>
              <AgingBar aging={totals.aging} />
            </div>
          )}

          <div className="inline-flex flex-wrap p-1 bg-zinc-950 border border-zinc-900 rounded-xl gap-1">
            {TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setTab(t.value)}
                className={`px-4 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  tab === t.value ? 'bg-amber-500 text-black shadow-md' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
                {t.value === 'events' && openEvents.length > 0 ? ` (${openEvents.length})` : ''}
                {t.value === 'todo' && todoCount > 0 ? ` (${todoCount})` : ''}
              </button>
            ))}
          </div>

          {tab === 'customers' && (
            <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold tracking-wider">
                      <th className={th}>לקוח</th>
                      <th className={th}>יתרה פתוחה</th>
                      <th className={th}>עוד לא הגיע מועד</th>
                      <th className={th}>1–30</th>
                      <th className={th}>31–60</th>
                      <th className={th}>61–90</th>
                      <th className={th}>90+</th>
                      <th className={th}>האיחור הוותיק</th>
                      <th className={th}>תשלום אחרון</th>
                      <th className={th} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
                    {customerRows.map((l) => {
                      const s = l.summary
                      const cell = (v: number, danger = false) =>
                        v > 0 ? <Money value={v} className={danger ? 'text-red-400 font-semibold' : ''} /> : <span className="text-zinc-700">—</span>
                      return (
                        <tr key={l.customer.id} className="hover:bg-zinc-900/20 transition-colors">
                          <td className="py-3 px-4 font-bold text-zinc-100">
                            <Link href={`/customers/${l.customer.id}`} className="hover:text-amber-400 transition-colors">
                              {l.customer.name}
                            </Link>
                            {s.unallocatedCredit > 0 && (
                              <span className="block text-[11px] font-semibold text-amber-400">
                                זכות לא משויכת <Money value={s.unallocatedCredit} />
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <Money value={s.openBalance} className="font-bold" />
                          </td>
                          <td className="py-3 px-4">{cell(s.aging.notDue)}</td>
                          <td className="py-3 px-4">{cell(s.aging.d1_30, true)}</td>
                          <td className="py-3 px-4">{cell(s.aging.d31_60, true)}</td>
                          <td className="py-3 px-4">{cell(s.aging.d61_90, true)}</td>
                          <td className="py-3 px-4">{cell(s.aging.d90p, true)}</td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                            {s.oldestOverdueDays > 0 ? daysLabel(s.oldestOverdueDays) : '—'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                            {s.lastPaymentDate ? formatDate(s.lastPaymentDate) : '—'}
                          </td>
                          <td className="py-3 px-4 text-left">
                            <Link
                              href={`/customers/${l.customer.id}`}
                              title="לכרטסת"
                              className="inline-flex p-2 bg-zinc-900 hover:bg-amber-500/10 text-zinc-400 hover:text-amber-400 rounded-lg transition-all"
                            >
                              <ChevronLeft className="h-4 w-4" />
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                    {customerRows.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-sm text-zinc-500">
                          אין כרגע לקוחות עם יתרה פתוחה.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {customerRows.length > 0 && (
                    <tfoot>
                      <tr className="border-t border-zinc-800 bg-black/40 text-sm font-bold">
                        <td className="py-3.5 px-4 text-zinc-400">סה&quot;כ</td>
                        <td className="py-3.5 px-4">
                          <Money value={totals.open} />
                        </td>
                        <td className="py-3.5 px-4">
                          <Money value={totals.aging.notDue} />
                        </td>
                        <td className="py-3.5 px-4">
                          <Money value={totals.aging.d1_30} />
                        </td>
                        <td className="py-3.5 px-4">
                          <Money value={totals.aging.d31_60} />
                        </td>
                        <td className="py-3.5 px-4">
                          <Money value={totals.aging.d61_90} />
                        </td>
                        <td className="py-3.5 px-4">
                          <Money value={totals.aging.d90p} />
                        </td>
                        <td colSpan={3} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {tab === 'events' && (
            <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold tracking-wider">
                      <th className={th}>לקוח</th>
                      <th className={th}>אירוע</th>
                      <th className={th}>נותר</th>
                      <th className={th}>מועד לתשלום</th>
                      <th className={th}>מצב</th>
                      <th className={th} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
                    {openEvents.map(eventRow)}
                    {openEvents.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-sm text-zinc-500">
                          אין אירועים פתוחים לתשלום.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'forecast' && (
            <div className="space-y-4">
              <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-5">
                <ForecastChart buckets={forecast} />
              </div>
              <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold tracking-wider">
                        <th className={th}>חודש</th>
                        <th className={th}>יתרות לפי מועד</th>
                        <th className={th}>צ&apos;קים לפירעון</th>
                        <th className={th}>סה&quot;כ צפוי</th>
                        <th className={th}>אירועים</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
                      {forecast
                        .filter((b) => b.open + b.checks > 0)
                        .map((b) => (
                          <tr key={b.key} className="align-top">
                            <td className="py-3 px-4 font-bold text-zinc-100 whitespace-nowrap">{b.label}</td>
                            <td className="py-3 px-4">
                              <Money value={b.open} />
                            </td>
                            <td className="py-3 px-4">{b.checks > 0 ? <Money value={b.checks} /> : <span className="text-zinc-700">—</span>}</td>
                            <td className="py-3 px-4">
                              <Money value={b.open + b.checks} className="font-bold" />
                            </td>
                            <td className="py-3 px-4 text-xs text-zinc-400">
                              {b.entries.map((e) => (
                                <span key={e.item.id} className="block">
                                  {e.customerName} · {e.item.name} ({formatDate(e.item.due.dueDate)}) — <Money value={e.item.remaining} />
                                </span>
                              ))}
                              {b.checkEntries.map((c) => (
                                <span key={c.payment.id} className="block">
                                  צ&apos;ק {c.payment.payment.reference ?? ''} · {c.customerName} — <Money value={c.payment.amount} />
                                </span>
                              ))}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'todo' && (
            <div className="space-y-4">
              {todoCount === 0 && (
                <p className="text-center text-sm text-zinc-500 py-10">אין כרגע משהו שמחכה לטיפול.</p>
              )}
              {todo.missingInvoice.length > 0 && (
                <section className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4 space-y-2">
                  <h2 className="text-sm font-bold text-amber-400">אירועים שעוד לא הוזנה להם חשבונית ({todo.missingInvoice.length})</h2>
                  {todo.missingInvoice.map(({ ledger, item }) => (
                    <Link
                      key={item.id}
                      href={`/customers/${ledger.customer.id}`}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 rounded-lg border border-zinc-900 bg-black/40 hover:border-zinc-800 text-xs"
                    >
                      <span className="font-bold text-zinc-200">{ledger.customer.name}</span>
                      <span className="text-zinc-400">
                        {item.name} · {formatDate(item.eventDate)}
                      </span>
                      <Money value={item.total} className="mr-auto text-zinc-300" />
                    </Link>
                  ))}
                </section>
              )}
              {todo.passedConfirmed.length > 0 && (
                <section className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4 space-y-2">
                  <h2 className="text-sm font-bold text-amber-400">אירועים שעברו ועדיין במצב &apos;מאושר&apos; ({todo.passedConfirmed.length})</h2>
                  {todo.passedConfirmed.map(({ ledger, item }) => (
                    <Link
                      key={item.id}
                      href={`/orders/${item.id}`}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 rounded-lg border border-zinc-900 bg-black/40 hover:border-zinc-800 text-xs"
                    >
                      <span className="font-bold text-zinc-200">{ledger.customer.name}</span>
                      <span className="text-zinc-400">
                        {item.name} · {formatDate(item.eventDate)}
                      </span>
                      <span className="mr-auto text-zinc-500">לסמן &apos;הושלם&apos;</span>
                    </Link>
                  ))}
                </section>
              )}
              {todo.missingReceipt.length > 0 && (
                <section className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4 space-y-2">
                  <h2 className="text-sm font-bold text-amber-400">תשלומים בלי מספר קבלה ({todo.missingReceipt.length})</h2>
                  {todo.missingReceipt.map(({ ledger, payment }) => (
                    <Link
                      key={payment.id}
                      href={`/customers/${ledger.customer.id}`}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 rounded-lg border border-zinc-900 bg-black/40 hover:border-zinc-800 text-xs"
                    >
                      <span className="font-bold text-zinc-200">{ledger.customer.name}</span>
                      <span className="text-zinc-400">
                        {formatDate(payment.date)} · {paymentMethodLabel(payment.method)}
                      </span>
                      <Money value={payment.amount} className="mr-auto text-zinc-300" />
                    </Link>
                  ))}
                </section>
              )}
            </div>
          )}
        </>
      )}

      {payLedger && (
        <RecordPaymentModal
          isOpen={!!payFor}
          ledger={payLedger}
          focusOrderId={payFor?.orderId}
          onClose={() => setPayFor(null)}
          onSaved={handlePaymentSaved}
        />
      )}
      <CustomDialogs />
      {busy && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-zinc-950/85 border border-zinc-900 rounded-2xl p-6 flex flex-col items-center shadow-2xl">
            <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
            <p className="text-zinc-200 text-sm font-bold">מעבד בקשה, אנא המתן...</p>
          </div>
        </div>
      )}
    </div>
  )
}
