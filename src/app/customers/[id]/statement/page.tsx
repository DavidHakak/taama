'use client'

import { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, ChevronRight, Loader2, Printer } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import {
  DEFAULT_BUSINESS_SETTINGS,
  errorMessage,
  fetchBusinessSettings,
  fetchCustomerLedgerData,
  ledgerFor,
  type BusinessSettings,
  type LedgerCustomerRow,
} from '@/components/ledger/ledgerData'
import { addDaysIso, formatDate, todayIso } from '@/utils/dates'
import { formatMoney } from '@/utils/money'
import { daysLabel, formatPaymentTerms, paymentMethodLabel, vatBreakdown } from '@/utils/ledger'

interface PageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string; to?: string }>
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** סכום בטבלה: ltr כדי שסימן השקל יישאר במקומו */
function Amount({ value, strong = false }: { value: number; strong?: boolean }) {
  return (
    <span dir="ltr" className={`font-mono tabular-nums whitespace-nowrap ${strong ? 'font-bold' : ''}`}>
      {formatMoney(value)}
    </span>
  )
}

/** דף חשבון ללקוח, להדפסה או לשמירה כ-PDF: אירועים פתוחים, תשלומים ויתרה */
export default function CustomerStatementPage({ params, searchParams }: PageProps) {
  const { id } = use(params)
  const query = use(searchParams)
  const from = query.from && ISO_DATE.test(query.from) ? query.from : ''
  const to = query.to && ISO_DATE.test(query.to) ? query.to : ''
  const fullStatement = !!(from || to)

  const supabase = createClient()
  const today = todayIso()
  const [row, setRow] = useState<LedgerCustomerRow | null>(null)
  const [settings, setSettings] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([fetchCustomerLedgerData(supabase, id), fetchBusinessSettings(supabase)])
      .then(([data, business]) => {
        setRow(data)
        setSettings(business)
        if (!data) setError('הלקוח לא נמצא.')
      })
      .catch((err: unknown) => {
        console.error('Error loading statement:', err)
        setError(errorMessage(err, 'שגיאה בטעינת דף החשבון'))
      })
      .finally(() => setLoading(false))
  }, [supabase, id])

  const ledger = useMemo(
    () => (row ? ledgerFor(row, { today, from: from || null, to: to || null }) : null),
    [row, today, from, to]
  )

  // שם קובץ ה-PDF נלקח מכותרת המסמך
  useEffect(() => {
    if (row) document.title = `דף חשבון - ${row.name} - ${formatDate(today).replace(/\//g, '-')}`
  }, [row, today])

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center" dir="rtl">
        <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
        <p className="text-zinc-400 text-sm">מכין את דף החשבון...</p>
      </div>
    )
  }

  if (!row || !ledger) {
    return (
      <div className="min-h-screen bg-black p-6" dir="rtl">
        <div className="max-w-xl mx-auto p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-sm font-semibold">{error ?? 'הלקוח לא נמצא.'}</p>
        </div>
      </div>
    )
  }

  const { summary } = ledger
  const openItems = ledger.items
    .filter((i) => i.inBalance && i.remaining > 0)
    .sort((a, b) => a.due.dueDate.localeCompare(b.due.dueDate))
  const recentFrom = addDaysIso(today, -90)
  // תשלומים שנרשמו אוטומטית (תאריך משוער, בלי פרטים) לא מוצגים ללקוח כתשלומים שהתקבלו
  const recentPayments = ledger.payments
    .filter((p) => !p.isLegacy && p.date >= recentFrom)
    .sort((a, b) => b.date.localeCompare(a.date))
  const legacyIds = new Set(ledger.payments.filter((p) => p.isLegacy).map((p) => p.id))
  const hasVat = ledger.items.some((i) => Number(i.order.vat_rate ?? 0) > 0)
  const businessDetails = [
    settings.businessTaxId ? `${settings.taxStatus === 'licensed' ? 'ע.מ' : 'עוסק פטור'} ${settings.businessTaxId}` : null,
    settings.businessPhone || null,
    settings.businessEmail || null,
  ].filter(Boolean)

  return (
    <div className="min-h-screen bg-zinc-900 print:bg-white overflow-x-clip" dir="rtl">
      <style>{`
        @media print {
          @page { size: A4; margin: 14mm 12mm; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <header className="print:hidden h-16 border-b border-zinc-800 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-30 flex items-center justify-between px-6">
        <Link
          href={`/customers/${id}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-400 hover:text-white transition-colors"
        >
          <ChevronRight className="h-4.5 w-4.5" />
          <span>חזרה לכרטסת</span>
        </Link>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold text-xs rounded-xl shadow-lg shadow-amber-500/10 active:scale-[0.98] transition-all cursor-pointer"
        >
          <Printer className="h-4 w-4" />
          הדפס / שמור כ-PDF
        </button>
      </header>

      <main className="max-w-[210mm] mx-auto my-8 print:my-0 bg-white text-black shadow-2xl print:shadow-none p-10 print:p-0 space-y-8 text-right">
        {/* Business + document header */}
        <div className="flex items-start justify-between gap-6 border-b-2 border-black pb-5">
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" className="h-16 w-16 object-contain rounded-lg bg-black p-1" />
            <div>
              <h1 className="text-2xl font-black tracking-tight">{settings.businessName}</h1>
              {businessDetails.length > 0 && <p className="text-xs font-semibold text-black/60 mt-1">{businessDetails.join(' · ')}</p>}
            </div>
          </div>
          <div className="text-left">
            <p className="text-xl font-black">דף חשבון</p>
            <p className="text-xs font-semibold text-black/60 mt-1">הופק ב-{formatDate(today)}</p>
            {fullStatement && (
              <p className="text-xs font-semibold text-black/60">
                לתקופה {from ? formatDate(from) : 'מההתחלה'} – {to ? formatDate(to) : formatDate(today)}
              </p>
            )}
          </div>
        </div>

        {/* Customer + totals */}
        <div className="grid grid-cols-2 gap-6">
          <div className="space-y-1">
            <span className="block text-[11px] font-bold text-black/50">לכבוד</span>
            <p className="text-lg font-black">{row.name}</p>
            {row.company_number && <p className="text-xs font-semibold text-black/70">ח.פ {row.company_number}</p>}
            <p className="text-xs font-semibold text-black/70" dir="ltr" style={{ textAlign: 'right' }}>
              {row.phone}
            </p>
            {row.email && <p className="text-xs font-semibold text-black/70">{row.email}</p>}
            <p className="text-xs font-semibold text-black/70">תנאי תשלום: {formatPaymentTerms(row.payment_terms)}</p>
          </div>
          <div className="border-2 border-black rounded-xl p-4 space-y-2 self-start">
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-bold">{summary.netBalance < 0 ? 'זכות לטובתכם' : 'יתרה לתשלום'}</span>
              <span className="text-xl font-black">
                <Amount value={Math.abs(summary.netBalance)} />
              </span>
            </div>
            {summary.overdue > 0 && (
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="font-semibold">מתוכה שמועד תשלומה עבר</span>
                <Amount value={summary.overdue} strong />
              </div>
            )}
            {summary.unallocatedCredit > 0 && summary.netBalance >= 0 && (
              <div className="flex items-center justify-between gap-4 text-xs text-black/70">
                <span className="font-semibold">כולל קיזוז זכות</span>
                <Amount value={summary.unallocatedCredit} />
              </div>
            )}
          </div>
        </div>

        {/* Open events */}
        <section className="space-y-3">
          <h2 className="text-base font-black">אירועים פתוחים לתשלום</h2>
          {openItems.length === 0 ? (
            <p className="text-sm font-semibold text-black/60">אין אירועים פתוחים לתשלום. תודה!</p>
          ) : (
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-black text-right">
                  <th className="py-2 pl-2 font-bold">תאריך</th>
                  <th className="py-2 pl-2 font-bold">אירוע</th>
                  <th className="py-2 pl-2 font-bold">חשבונית</th>
                  <th className="py-2 pl-2 font-bold">סכום</th>
                  <th className="py-2 pl-2 font-bold">שולם</th>
                  <th className="py-2 pl-2 font-bold">יתרה</th>
                  <th className="py-2 font-bold">לתשלום עד</th>
                </tr>
              </thead>
              <tbody>
                {openItems.map((item) => (
                  <tr key={item.id} className="border-b border-black/15 break-inside-avoid">
                    <td className="py-2 pl-2 whitespace-nowrap">{formatDate(item.eventDate)}</td>
                    <td className="py-2 pl-2 font-semibold">{item.name}</td>
                    <td className="py-2 pl-2 font-mono">{item.order.invoice_number ?? '—'}</td>
                    <td className="py-2 pl-2">
                      <Amount value={item.total} />
                    </td>
                    <td className="py-2 pl-2">
                      <Amount value={item.paid} />
                    </td>
                    <td className="py-2 pl-2">
                      <Amount value={item.remaining} strong />
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {formatDate(item.due.dueDate)}
                      {item.state === 'overdue' && (
                        <span className="block text-[10px] font-bold">באיחור {daysLabel(item.daysOverdue)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-black font-bold">
                  <td className="py-2" colSpan={5}>
                    סה&quot;כ יתרה על אירועים
                  </td>
                  <td className="py-2" colSpan={2}>
                    <Amount value={summary.openBalance} strong />
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
          {hasVat && (
            <p className="text-[10px] font-semibold text-black/60">
              הסכומים כוללים מע&quot;מ. פירוט: לפני מע&quot;מ{' '}
              <Amount value={openItems.reduce((s, i) => s + vatBreakdown(i.order, i.remaining).net, 0)} />, מע&quot;מ{' '}
              <Amount value={openItems.reduce((s, i) => s + vatBreakdown(i.order, i.remaining).vat, 0)} />.
            </p>
          )}
        </section>

        {fullStatement ? (
          <section className="space-y-3">
            <h2 className="text-base font-black">תנועות בתקופה</h2>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-black text-right">
                  <th className="py-2 pl-2 font-bold">תאריך</th>
                  <th className="py-2 pl-2 font-bold">פרטים</th>
                  <th className="py-2 pl-2 font-bold">חובה</th>
                  <th className="py-2 pl-2 font-bold">זכות</th>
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
                      <Amount value={ledger.openingBalance} strong />
                    </td>
                  </tr>
                )}
                {ledger.rows.map((r) => (
                  <tr key={r.key} className="border-b border-black/15 break-inside-avoid">
                    <td className="py-2 pl-2 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td className="py-2 pl-2">
                      <span className="font-semibold">
                        {r.kind === 'order' ? r.description : legacyIds.has(r.refId) ? 'תשלום' : `תשלום · ${r.description}`}
                      </span>
                    </td>
                    <td className="py-2 pl-2">{r.debit > 0 ? <Amount value={r.debit} /> : ''}</td>
                    <td className="py-2 pl-2">{r.credit > 0 ? <Amount value={r.credit} /> : ''}</td>
                    <td className="py-2">
                      <Amount value={r.balance} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-black font-bold">
                  <td className="py-2" colSpan={4}>
                    יתרה לסוף התקופה
                  </td>
                  <td className="py-2">
                    <Amount value={ledger.closingBalance} strong />
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>
        ) : (
          recentPayments.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-black">תשלומים שהתקבלו ב-90 הימים האחרונים</h2>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b-2 border-black text-right">
                    <th className="py-2 pl-2 font-bold">תאריך</th>
                    <th className="py-2 pl-2 font-bold">אמצעי</th>
                    <th className="py-2 pl-2 font-bold">אסמכתא</th>
                    <th className="py-2 font-bold">סכום</th>
                  </tr>
                </thead>
                <tbody>
                  {recentPayments.map((p) => (
                    <tr key={p.id} className="border-b border-black/15 break-inside-avoid">
                      <td className="py-2 pl-2">{formatDate(p.date)}</td>
                      <td className="py-2 pl-2">{paymentMethodLabel(p.method)}</td>
                      <td className="py-2 pl-2 font-mono">{p.payment.reference ?? '—'}</td>
                      <td className="py-2">
                        <Amount value={p.amount} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )
        )}

        {settings.paymentInstructions && (
          <section className="border-t border-black/20 pt-4 space-y-1">
            <h2 className="text-sm font-black">אמצעי תשלום</h2>
            <p className="text-xs font-semibold whitespace-pre-line">{settings.paymentInstructions}</p>
          </section>
        )}

        <p className="text-center text-xs font-semibold text-black/50 pt-4">תודה שבחרתם ב{settings.businessName}</p>
      </main>
    </div>
  )
}
