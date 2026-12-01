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
import {
  Amount,
  BalanceAmount,
  EventsDetailTable,
  MovementsTable,
  PaymentsDetailTable,
} from '@/components/ledger/StatementSections'
import { addDaysIso, formatDate, todayIso } from '@/utils/dates'
import { daysLabel, formatPaymentTerms, paymentMethodLabel, vatBreakdown } from '@/utils/ledger'

interface PageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ view?: string; from?: string; to?: string; ids?: string }>
}

/**
 * summary: דף חשבון מקוצר (יתרה, אירועים פתוחים ותשלומים אחרונים)
 * ledger: כרטסת מלאה בטווח תאריכים — כל אירוע עם התשלומים שלו, כל תשלום ועל מה שולם, והתנועות
 * events: רק האירועים שסומנו (או כולם), כל אחד עם התשלומים שלו
 * payments: רשימת התשלומים
 */
type StatementView = 'summary' | 'ledger' | 'events' | 'payments'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const VIEW_TITLES: Record<StatementView, string> = {
  summary: 'דף חשבון',
  ledger: 'כרטסת לקוח',
  events: 'פירוט אירועים',
  payments: 'רשימת תשלומים',
}

function parseView(view: string | undefined, hasRange: boolean): StatementView {
  if (view === 'ledger' || view === 'events' || view === 'payments' || view === 'summary') return view
  // קישורים ישנים עם טווח תאריכים הדפיסו את תנועות התקופה
  return hasRange ? 'ledger' : 'summary'
}

/** שורה בתיבת הסיכום שבראש הדף */
function TotalLine({ label, children, strong = false }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 ${strong ? 'text-sm font-bold' : 'text-xs font-semibold'}`}>
      <span>{label}</span>
      <span className={strong ? 'text-xl font-black' : ''}>{children}</span>
    </div>
  )
}

/** דף חשבון ללקוח, להדפסה או לשמירה כ-PDF: מקוצר, כרטסת מלאה, אירועים שנבחרו, או רשימת תשלומים */
export default function CustomerStatementPage({ params, searchParams }: PageProps) {
  const { id } = use(params)
  const query = use(searchParams)
  const from = query.from && ISO_DATE.test(query.from) ? query.from : ''
  const to = query.to && ISO_DATE.test(query.to) ? query.to : ''
  const view = parseView(query.view, !!(from || to))
  const ranged = view === 'ledger' && !!(from || to)
  const selectedIds = useMemo(() => new Set((query.ids ?? '').split(',').filter(Boolean)), [query.ids])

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
    () =>
      row ? ledgerFor(row, { today, from: ranged ? from || null : null, to: ranged ? to || null : null }) : null,
    [row, today, ranged, from, to]
  )

  // שם קובץ ה-PDF נלקח מכותרת המסמך
  useEffect(() => {
    if (row) document.title = `${VIEW_TITLES[view]} - ${row.name} - ${formatDate(today).replace(/\//g, '-')}`
  }, [row, today, view])

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center" dir="rtl">
        <Loader2 className="h-10 w-10 text-zinc-400 animate-spin mb-4" />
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
  const inRange = (date: string) => (!ranged || !from || date >= from) && (!ranged || !to || date <= to)
  const businessDetails = [
    settings.businessTaxId ? `${settings.taxStatus === 'licensed' ? 'ע.מ' : 'עוסק פטור'} ${settings.businessTaxId}` : null,
    settings.businessPhone || null,
    settings.businessEmail || null,
  ].filter(Boolean)

  /* --------------------------- מה נכנס לכל תצוגה --------------------------- */

  // דף מקוצר: אירועים פתוחים ותשלומים מ-90 הימים האחרונים. תשלומים שנרשמו אוטומטית
  // (תאריך משוער, בלי פרטים) לא מוצגים ללקוח כתשלומים שהתקבלו
  const openItems = ledger.items
    .filter((i) => i.inBalance && i.remaining > 0)
    .sort((a, b) => a.due.dueDate.localeCompare(b.due.dueDate))
  const recentFrom = addDaysIso(today, -90)
  const recentPayments = ledger.payments
    .filter((p) => !p.isLegacy && p.date >= recentFrom)
    .sort((a, b) => b.date.localeCompare(a.date))
  const hasVat = ledger.items.some((i) => Number(i.order.vat_rate ?? 0) > 0)

  // כרטסת מלאה: האירועים שהתקיימו בתקופה והתשלומים שהתקבלו בה, מהישן לחדש
  const periodItems = ledger.items.filter((i) => inRange(i.eventDate))
  const periodPayments = ledger.payments.filter((p) => inRange(p.date))
  const debitSum = ledger.rows.reduce((sum, r) => sum + r.debit, 0)
  const creditSum = ledger.rows.reduce((sum, r) => sum + r.credit, 0)

  // אירועים: רק מה שסומן, ובלי סימון — הכל
  const chosenItems = selectedIds.size > 0 ? ledger.items.filter((i) => selectedIds.has(i.id)) : ledger.items
  const chosenTotal = chosenItems.reduce((sum, i) => sum + i.total, 0)
  const chosenPaid = chosenItems.reduce((sum, i) => sum + i.paid, 0)
  const chosenRemaining = chosenItems.reduce((sum, i) => sum + i.remaining, 0)
  const chosenOverdue = chosenItems.filter((i) => i.state === 'overdue').reduce((sum, i) => sum + i.remaining, 0)

  const allPaymentsTotal = ledger.payments.reduce((sum, p) => sum + p.amount, 0)

  const showPaymentInstructions =
    !!settings.paymentInstructions &&
    (view === 'summary' || (view === 'ledger' && summary.netBalance > 0) || (view === 'events' && chosenRemaining > 0))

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
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-zinc-100 hover:bg-white text-zinc-950 font-bold text-xs rounded-xl shadow-lg shadow-black/40 active:scale-[0.98] transition-all cursor-pointer"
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
            <p className="text-xl font-black">{VIEW_TITLES[view]}</p>
            <p className="text-xs font-semibold text-black/60 mt-1">הופק ב-{formatDate(today)}</p>
            {view === 'ledger' && (
              <p className="text-xs font-semibold text-black/60">
                {ranged
                  ? `לתקופה ${from ? formatDate(from) : 'מההתחלה'} – ${to ? formatDate(to) : formatDate(today)}`
                  : 'כל התקופה'}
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
            {view === 'summary' && (
              <>
                <TotalLine label={summary.netBalance < 0 ? 'זכות לטובתכם' : 'יתרה לתשלום'} strong>
                  <Amount value={Math.abs(summary.netBalance)} />
                </TotalLine>
                {summary.overdue > 0 && (
                  <TotalLine label="מתוכה שמועד תשלומה עבר">
                    <Amount value={summary.overdue} strong />
                  </TotalLine>
                )}
                {summary.unallocatedCredit > 0 && summary.netBalance >= 0 && (
                  <TotalLine label="כולל קיזוז זכות">
                    <Amount value={summary.unallocatedCredit} />
                  </TotalLine>
                )}
              </>
            )}

            {view === 'ledger' && (
              <>
                {ranged && from && (
                  <TotalLine label="יתרת פתיחה">
                    <BalanceAmount value={ledger.openingBalance} />
                  </TotalLine>
                )}
                <TotalLine label={ranged ? 'חיובים בתקופה' : 'סה"כ חיובים'}>
                  <Amount value={debitSum} />
                </TotalLine>
                <TotalLine label={ranged ? 'תשלומים בתקופה' : 'סה"כ תשלומים'}>
                  <Amount value={creditSum} />
                </TotalLine>
                <div className="border-t border-black/30 pt-2">
                  <TotalLine label={ranged ? 'יתרה לסוף התקופה' : 'יתרה כוללת'} strong>
                    <BalanceAmount value={ledger.closingBalance} />
                  </TotalLine>
                </div>
                {!ranged && summary.futureBilled > 0 && (
                  <p className="text-[10px] font-semibold text-black/60">
                    כולל חיובים של <Amount value={summary.futureBilled} /> על אירועים שעוד לא התקיימו
                  </p>
                )}
                <div className="border-t border-black/30 pt-2 space-y-1">
                  <TotalLine label={summary.netBalance < 0 ? 'זכות לטובתכם היום' : 'לתשלום היום'}>
                    <Amount value={Math.abs(summary.netBalance)} strong />
                  </TotalLine>
                  {summary.overdue > 0 && (
                    <TotalLine label="מתוכו שמועד תשלומו עבר">
                      <Amount value={summary.overdue} strong />
                    </TotalLine>
                  )}
                </div>
              </>
            )}

            {view === 'events' && (
              <>
                <TotalLine label={chosenItems.length === 1 ? 'אירוע אחד' : `${chosenItems.length} אירועים`}>
                  <Amount value={chosenTotal} />
                </TotalLine>
                <TotalLine label="שולם">
                  <Amount value={chosenPaid} />
                </TotalLine>
                <div className="border-t border-black/30 pt-2">
                  <TotalLine label="נותר לתשלום" strong>
                    <Amount value={chosenRemaining} />
                  </TotalLine>
                </div>
                {chosenOverdue > 0 && (
                  <TotalLine label="מתוכו שמועד תשלומו עבר">
                    <Amount value={chosenOverdue} strong />
                  </TotalLine>
                )}
              </>
            )}

            {view === 'payments' && (
              <>
                <TotalLine
                  label={ledger.payments.length === 1 ? 'תשלום אחד, סה"כ' : `${ledger.payments.length} תשלומים, סה"כ`}
                  strong
                >
                  <Amount value={allPaymentsTotal} />
                </TotalLine>
                {summary.unallocatedCredit > 0 && (
                  <TotalLine label="מתוכם שלא שויך לאירוע (זכות)">
                    <Amount value={summary.unallocatedCredit} />
                  </TotalLine>
                )}
              </>
            )}
          </div>
        </div>

        {/* ------------------------------ דף מקוצר ------------------------------ */}
        {view === 'summary' && (
          <>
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
                    {/* שורה רגילה ולא tfoot, כדי ש-Chrome לא יחזור עליה בתחתית כל עמוד */}
                    <tr className="border-t-2 border-black font-bold break-inside-avoid">
                      <td className="py-2" colSpan={5}>
                        סה&quot;כ יתרה על אירועים
                      </td>
                      <td className="py-2" colSpan={2}>
                        <Amount value={summary.openBalance} strong />
                      </td>
                    </tr>
                  </tbody>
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

            {recentPayments.length > 0 && (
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
            )}
          </>
        )}

        {/* ----------------------------- כרטסת מלאה ----------------------------- */}
        {view === 'ledger' && (
          <>
            <section className="space-y-3">
              <h2 className="text-base font-black">פירוט לפי אירוע</h2>
              <p className="text-[11px] font-semibold text-black/60 -mt-1">
                כל אירוע{ranged ? ' שהתקיים בתקופה' : ''}, ומתחתיו כל תשלום ששולם עליו.
              </p>
              {periodItems.length === 0 ? (
                <p className="text-sm font-semibold text-black/60">אין אירועים{ranged ? ' בתקופה' : ''}.</p>
              ) : (
                <EventsDetailTable items={periodItems} />
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-base font-black">פירוט תשלומים</h2>
              <p className="text-[11px] font-semibold text-black/60 -mt-1">
                כל תשלום{ranged ? ' שהתקבל בתקופה' : ''}, ועל אילו אירועים התחלק.
              </p>
              {periodPayments.length === 0 ? (
                <p className="text-sm font-semibold text-black/60">לא התקבלו תשלומים{ranged ? ' בתקופה' : ''}.</p>
              ) : (
                <PaymentsDetailTable payments={periodPayments} />
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-base font-black">תנועות ויתרה מצטברת</h2>
              <MovementsTable ledger={ledger} from={ranged ? from : ''} ranged={ranged} />
            </section>
          </>
        )}

        {/* ------------------------------- אירועים ------------------------------- */}
        {view === 'events' && (
          <section className="space-y-3">
            <h2 className="text-base font-black">
              {selectedIds.size > 0 ? 'האירועים שנבחרו' : 'כל האירועים'}
            </h2>
            {chosenItems.length === 0 ? (
              <p className="text-sm font-semibold text-black/60">האירועים שנבחרו לא נמצאו.</p>
            ) : (
              <EventsDetailTable items={chosenItems} />
            )}
            {chosenItems.some((i) => Number(i.order.vat_rate ?? 0) > 0) && (
              <p className="text-[10px] font-semibold text-black/60">הסכומים כוללים מע&quot;מ.</p>
            )}
          </section>
        )}

        {/* ------------------------------- תשלומים ------------------------------- */}
        {view === 'payments' && (
          <section className="space-y-3">
            <h2 className="text-base font-black">כל התשלומים</h2>
            {ledger.payments.length === 0 ? (
              <p className="text-sm font-semibold text-black/60">עדיין לא נרשמו תשלומים.</p>
            ) : (
              <PaymentsDetailTable payments={ledger.payments} />
            )}
          </section>
        )}

        {showPaymentInstructions && (
          <section className="border-t border-black/20 pt-4 space-y-1 break-inside-avoid">
            <h2 className="text-sm font-black">אמצעי תשלום</h2>
            <p className="text-xs font-semibold whitespace-pre-line">{settings.paymentInstructions}</p>
          </section>
        )}

        <p className="text-center text-xs font-semibold text-black/50 pt-4">תודה שבחרתם ב{settings.businessName}</p>
      </main>
    </div>
  )
}
