'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertCircle, Download, Edit2, FileText, Loader2, ReceiptText, Trash2 } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { useCustomDialogs } from '@/hooks/useCustomDialogs'
import { DateInput } from '@/components/ui/DateInput'
import { CustomSelect } from '@/components/ui/CustomSelect'
import InvoiceModal from '@/components/ledger/InvoiceModal'
import Money from '@/components/ledger/Money'
import RecordPaymentModal, { type SavedPaymentResult } from '@/components/ledger/RecordPaymentModal'
import {
  DEFAULT_BUSINESS_SETTINGS,
  errorMessage,
  fetchAllLedgerData,
  fetchBusinessSettings,
  ledgerFor,
  type BusinessSettings,
  type LedgerCustomerRow,
} from '@/components/ledger/ledgerData'
import { addDaysIso, endOfMonthIso, formatDate, todayIso } from '@/utils/dates'
import { formatMoney } from '@/utils/money'
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  paymentMethodLabel,
  paymentsCsv,
  type CustomerLedger,
  type JournalRow,
  type LedgerItem,
  type LedgerPaymentView,
  type PaymentMethod,
} from '@/utils/ledger'

interface JournalEntry {
  view: LedgerPaymentView
  ledger: CustomerLedger
  customerTaxId: string | null
}

const th = 'py-3.5 px-4'

/** יומן תקבולים: כל התשלומים בטווח תאריכים, סיכום לפי אמצעי תשלום, עריכה, וייצוא לרואה החשבון */
export default function PaymentsJournal() {
  const router = useRouter()
  const supabase = createClient()
  const { showAlert, showConfirm, CustomDialogs } = useCustomDialogs()
  const today = todayIso()
  const monthStart = `${today.slice(0, 7)}-01`
  const lastMonthEnd = addDaysIso(monthStart, -1)
  const lastMonthStart = `${lastMonthEnd.slice(0, 7)}-01`

  const presets = [
    { label: 'החודש', from: monthStart, to: endOfMonthIso(today) },
    { label: 'החודש הקודם', from: lastMonthStart, to: lastMonthEnd },
    { label: 'השנה', from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` },
    { label: 'הכל', from: '', to: '' },
  ]

  const [rows, setRows] = useState<LedgerCustomerRow[]>([])
  const [settings, setSettings] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [from, setFrom] = useState(monthStart)
  const [to, setTo] = useState(endOfMonthIso(today))
  const [methods, setMethods] = useState<Set<string>>(new Set())
  const [customerFilter, setCustomerFilter] = useState('')
  const [editing, setEditing] = useState<{ customerId: string; paymentId: string } | null>(null)
  const [invoiceItem, setInvoiceItem] = useState<LedgerItem | null>(null)

  const fetchAll = useCallback(
    () => Promise.all([fetchAllLedgerData(supabase), fetchBusinessSettings(supabase)]),
    [supabase]
  )

  useEffect(() => {
    let cancelled = false
    fetchAll()
      .then(([data, business]) => {
        if (cancelled) return
        setRows(data)
        setSettings(business)
      })
      .catch((err: unknown) => {
        console.error('Error loading payments journal:', err)
        if (!cancelled) setError(errorMessage(err, 'שגיאה בטעינת היומן'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [fetchAll])

  const ledgers = useMemo(() => rows.map((row) => ledgerFor(row, { today })), [rows, today])

  const allEntries = useMemo<JournalEntry[]>(
    () =>
      ledgers.flatMap((ledger) => {
        const row = rows.find((r) => r.id === ledger.customer.id)
        return ledger.payments.map((view) => ({ view, ledger, customerTaxId: row?.company_number ?? null }))
      }),
    [ledgers, rows]
  )

  const entries = allEntries
    .filter((e) => (!from || e.view.date >= from) && (!to || e.view.date <= to))
    .filter((e) => methods.size === 0 || methods.has(e.view.method))
    .filter((e) => !customerFilter || e.ledger.customer.id === customerFilter)
    .sort((a, b) => b.view.date.localeCompare(a.view.date))

  const total = entries.reduce((sum, e) => sum + e.view.amount, 0)
  const byMethod = new Map<string, { amount: number; count: number }>()
  for (const e of entries) {
    const current = byMethod.get(e.view.method) ?? { amount: 0, count: 0 }
    byMethod.set(e.view.method, { amount: current.amount + e.view.amount, count: current.count + 1 })
  }
  const methodTotals = [...byMethod.entries()].sort((a, b) => b[1].amount - a[1].amount)

  const editingLedger = editing ? ledgers.find((l) => l.customer.id === editing.customerId) : undefined

  const toggleMethod = (method: string) =>
    setMethods((prev) => {
      const next = new Set(prev)
      if (next.has(method)) next.delete(method)
      else next.add(method)
      return next
    })

  /** טעינה מחדש אחרי שינוי, וסנכרון ה-router עם המסד */
  const runMutation = async (mutate: () => Promise<string | null>, failure: string) => {
    try {
      setBusy(true)
      const message = await mutate()
      const [data, business] = await fetchAll()
      setRows(data)
      setSettings(business)
      router.refresh()
      if (message) showAlert(message, 'הצלחה', 'success')
    } catch (err: unknown) {
      console.error(failure, err)
      showAlert(errorMessage(err, failure), 'שגיאה', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handlePaymentSaved = (result: SavedPaymentResult) => {
    const before = editingLedger ? new Map(editingLedger.items.map((i) => [i.id, i])) : new Map<string, LedgerItem>()
    setEditing(null)
    runMutation(async () => {
      const reopened = result.orders.filter((o) => o.status === 'Completed' && before.get(o.id)?.order.status === 'Paid')
      const nowPaid = result.orders.filter((o) => o.status === 'Paid' && before.get(o.id)?.order.status !== 'Paid')
      return [
        'התשלום עודכן.',
        nowPaid.length > 0 ? `סומנו כ'שולם': ${nowPaid.map((o) => before.get(o.id)?.name).join(', ')}.` : '',
        reopened.length > 0 ? `נפתחו שוב לתשלום: ${reopened.map((o) => before.get(o.id)?.name).join(', ')}.` : '',
      ]
        .filter(Boolean)
        .join('\n')
    }, 'שגיאה ברענון היומן')
  }

  const handleDelete = ({ view, ledger }: JournalEntry) => {
    const reopened = view.allocations.map((a) => `"${a.orderName}"`).join(', ')
    showConfirm(
      `למחוק לגמרי את התשלום של ${ledger.customer.name} מ-${formatDate(view.date)} על ${formatMoney(view.amount)}?` +
        (reopened ? `\n${reopened} ייפתחו שוב לתשלום על הסכום ששויך אליהם.` : '') +
        '\nהמחיקה סופית ואי אפשר לבטל אותה.',
      () =>
        runMutation(async () => {
          const { error: rpcError } = await supabase.rpc('delete_customer_payment', { p_payment_id: view.id })
          if (rpcError) throw rpcError
          return 'התשלום נמחק מהיומן ומהכרטסת.'
        }, 'שגיאה במחיקת התשלום'),
      'מחיקת תשלום'
    )
  }

  const exportCsv = () => {
    const journalRows: JournalRow[] = [...entries]
      .sort((a, b) => a.view.date.localeCompare(b.view.date))
      .map((e) => ({
        date: e.view.date,
        customerName: e.ledger.customer.name,
        customerTaxId: e.customerTaxId,
        amount: e.view.amount,
        method: e.view.method,
        reference: e.view.payment.reference ?? null,
        installments: e.view.payment.installments ?? null,
        checkDueDate: e.view.payment.check_due_date ?? null,
        receiptNumber: e.view.payment.receipt_number ?? null,
        events: e.view.allocations.map((a) => `${a.orderName} (${formatDate(a.eventDate)})`).join('; '),
        notes: e.view.payment.notes ?? null,
      }))
    const blob = new Blob([paymentsCsv(journalRows)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const range = from || to ? `${formatDate(from || entries.at(-1)?.view.date || today)}-${formatDate(to || today)}` : 'הכל'
    link.href = url
    link.download = `יומן-תקבולים-${range.replace(/\//g, '.')}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const customerOptions = rows.map((r) => ({ value: r.id, label: r.name }))

  return (
    <div className="space-y-6 text-right" dir="rtl">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
            <ReceiptText className="h-8 w-8 text-amber-500" />
            יומן תקבולים
          </h1>
          <p className="text-zinc-400 text-sm mt-1">כל התשלומים שהתקבלו, לפי תאריך ואמצעי תשלום — עם עריכה וייצוא לרואה החשבון.</p>
        </div>
        <button
          type="button"
          disabled={loading || busy || entries.length === 0}
          onClick={exportCsv}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold text-xs rounded-xl shadow-lg shadow-amber-500/10 transition-all cursor-pointer disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          ייצוא לאקסל (CSV)
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">{error}</p>
        </div>
      )}

      {/* Filters: one row above the data */}
      <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setFrom(p.from)
                  setTo(p.to)
                }}
                className={`px-3 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                  from === p.from && to === p.to
                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <label className="text-xs font-semibold text-zinc-400">
            <span className="block mb-1">מתאריך</span>
            <DateInput
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-36 px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white text-sm font-semibold"
            />
          </label>
          <label className="text-xs font-semibold text-zinc-400">
            <span className="block mb-1">עד תאריך</span>
            <DateInput
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-36 px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white text-sm font-semibold"
            />
          </label>
          <div className="w-56">
            <span className="block mb-1 text-xs font-semibold text-zinc-400">לקוח</span>
            <CustomSelect
              options={[{ value: '', label: 'כל הלקוחות' }, ...customerOptions]}
              value={customerFilter}
              onChange={setCustomerFilter}
              placeholder="כל הלקוחות"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([...PAYMENT_METHODS, 'legacy'] as PaymentMethod[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => toggleMethod(m)}
              aria-pressed={methods.has(m)}
              className={`px-3 py-1.5 text-[11px] font-bold rounded-lg border transition-all cursor-pointer ${
                methods.has(m)
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                  : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
              }`}
            >
              {PAYMENT_METHOD_LABELS[m]}
            </button>
          ))}
          {methods.size > 0 && (
            <button
              type="button"
              onClick={() => setMethods(new Set())}
              className="px-3 py-1.5 text-[11px] font-bold text-zinc-500 hover:text-white cursor-pointer"
            >
              כל האמצעים
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-24">
          <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
          <p className="text-zinc-400 text-sm">טוען את היומן...</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4">
              <span className="block text-xs font-semibold text-zinc-500 mb-1.5">סה&quot;כ התקבל</span>
              <Money value={total} className="text-xl font-black text-emerald-400" />
              <span className="block text-[11px] font-semibold text-zinc-500 mt-1">{entries.length} תשלומים</span>
            </div>
            {methodTotals.map(([method, t]) => (
              <div key={method} className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4">
                <span className="block text-xs font-semibold text-zinc-500 mb-1.5">{paymentMethodLabel(method)}</span>
                <Money value={t.amount} className="text-xl font-black text-zinc-100" />
                <span className="block text-[11px] font-semibold text-zinc-500 mt-1">
                  {t.count} תשלומים{method === 'legacy' ? ' · נרשמו אוטומטית' : ''}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold tracking-wider">
                    <th className={th}>תאריך</th>
                    <th className={th}>לקוח</th>
                    <th className={th}>סכום</th>
                    <th className={th}>אמצעי ופרטים</th>
                    <th className={th}>קבלה</th>
                    <th className={th}>על אירועים · חשבונית</th>
                    <th className={`${th} text-left`}>פעולות</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
                  {entries.map((entry) => {
                    const { view, ledger } = entry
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
                          <Link href={`/customers/${ledger.customer.id}`} className="font-bold text-zinc-100 hover:text-amber-400 transition-colors">
                            {ledger.customer.name}
                          </Link>
                        </td>
                        <td className="py-3 px-4">
                          <Money value={view.amount} className="font-bold text-emerald-400" />
                        </td>
                        <td className="py-3 px-4">
                          <span className="block font-semibold text-zinc-200">{paymentMethodLabel(view.method)}</span>
                          {details.length > 0 && <span className="block text-[11px] text-zinc-500">{details.join(' · ')}</span>}
                          {p.notes && <span className="block text-[11px] text-zinc-500 mt-0.5 max-w-xs">{p.notes}</span>}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {p.receipt_number ? (
                            <span className="font-mono text-zinc-200">{p.receipt_number}</span>
                          ) : view.missingReceipt ? (
                            <span className="text-[11px] font-bold text-amber-400">חסרה קבלה</span>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-zinc-400 min-w-[220px]">
                          {view.allocations.length === 0
                            ? 'זכות לקוח (לא שויך)'
                            : view.allocations.map((a) => {
                                const item = ledger.items.find((i) => i.id === a.orderId)
                                return (
                                  <span key={a.orderId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5">
                                    <span>
                                      {a.orderName} · {formatDate(a.eventDate)} — <Money value={a.amount} />
                                    </span>
                                    {item && (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setInvoiceItem(item)}
                                        title={item.order.invoice_number ? 'עריכה או הסרה של החשבונית' : 'הזנת חשבונית לאירוע'}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
                                          item.order.invoice_number
                                            ? 'border-zinc-800 text-zinc-300 hover:text-amber-400 hover:border-amber-500/30'
                                            : 'border-dashed border-zinc-800 text-zinc-500 hover:text-amber-400 hover:border-amber-500/30'
                                        }`}
                                      >
                                        <FileText className="h-3 w-3" />
                                        {item.order.invoice_number ? (
                                          <span className="font-mono">{item.order.invoice_number}</span>
                                        ) : (
                                          'חשבונית'
                                        )}
                                      </button>
                                    )}
                                  </span>
                                )
                              })}
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setEditing({ customerId: ledger.customer.id, paymentId: view.id })}
                              title="ערוך את פרטי התשלום"
                              className="inline-flex p-2 bg-zinc-900 hover:bg-amber-500/10 text-zinc-400 hover:text-amber-400 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDelete(entry)}
                              title="מחק את התשלום לגמרי"
                              className="inline-flex p-2 bg-zinc-900 hover:bg-red-500/10 text-zinc-400 hover:text-red-400 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {entries.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-zinc-500">
                        אין תשלומים בטווח ובסינון שנבחרו.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {editingLedger && (
        <RecordPaymentModal
          isOpen={!!editing}
          ledger={editingLedger}
          paymentId={editing?.paymentId}
          onClose={() => setEditing(null)}
          onSaved={handlePaymentSaved}
        />
      )}
      <InvoiceModal
        isOpen={!!invoiceItem}
        items={invoiceItem ? [invoiceItem] : []}
        showAllocationNumber={settings.taxStatus === 'licensed'}
        onClose={() => setInvoiceItem(null)}
        onSaved={() => {
          setInvoiceItem(null)
          runMutation(async () => 'החשבונית עודכנה.', 'שגיאה ברענון היומן')
        }}
      />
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
