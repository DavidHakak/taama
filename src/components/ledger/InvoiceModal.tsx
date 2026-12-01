'use client'

import { useState } from 'react'
import { Check, FileText, Loader2, X } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { DateInput } from '@/components/ui/DateInput'
import Money from '@/components/ledger/Money'
import { errorMessage } from '@/components/ledger/ledgerData'
import { formatDate, todayIso } from '@/utils/dates'
import type { LedgerItem } from '@/utils/ledger'

interface InvoiceModalProps {
  isOpen: boolean
  /** אירוע אחד, או כמה אירועים בחשבונית אחת (למשל חשבונית חודשית) */
  items: Pick<LedgerItem, 'id' | 'name' | 'eventDate' | 'total' | 'order'>[]
  /** עוסק מורשה: מציג את שדה מספר ההקצאה */
  showAllocationNumber: boolean
  onClose: () => void
  onSaved: () => void
}

export default function InvoiceModal({ isOpen, ...props }: InvoiceModalProps) {
  if (!isOpen || props.items.length === 0) return null
  return <InvoiceDialog {...props} />
}

const inputClass =
  'w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white placeholder-zinc-600 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold font-mono disabled:opacity-50'

function InvoiceDialog({ items, showAllocationNumber, onClose, onSaved }: Omit<InvoiceModalProps, 'isOpen'>) {
  const supabase = createClient()
  // כשכל האירועים כבר באותה חשבונית — מתחילים ממנה
  const first = items[0].order
  const shared = items.every(
    (i) => i.order.invoice_number === first.invoice_number && i.order.invoice_date === first.invoice_date
  )
  const [number, setNumber] = useState(shared ? first.invoice_number ?? '' : '')
  const [date, setDate] = useState(shared && first.invoice_date ? first.invoice_date : todayIso())
  const [allocationNumber, setAllocationNumber] = useState(shared ? first.invoice_allocation_number ?? '' : '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const total = items.reduce((sum, i) => sum + i.total, 0)
  const hasInvoice = items.some((i) => i.order.invoice_number)

  const save = async (clear: boolean) => {
    setError(null)
    if (!clear && !number.trim()) return setError('יש להזין מספר חשבונית')
    if (!clear && !date) return setError('יש לבחור תאריך חשבונית')
    try {
      setSubmitting(true)
      const { error: updateError } = await supabase
        .from('orders')
        .update(
          clear
            ? { invoice_number: null, invoice_date: null, invoice_allocation_number: null }
            : {
                invoice_number: number.trim(),
                invoice_date: date,
                invoice_allocation_number: allocationNumber.trim() || null,
              }
        )
        .in(
          'id',
          items.map((i) => i.id)
        )
      if (updateError) throw updateError
      onSaved()
    } catch (err: unknown) {
      console.error('Error saving invoice:', err)
      setError(errorMessage(err, 'שגיאה בשמירת החשבונית'))
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs" dir="rtl">
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        <div className="h-14 shrink-0 flex items-center justify-between px-6 border-b border-zinc-900">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <FileText className="h-5 w-5 text-amber-500" />
            {items.length > 1 ? `חשבונית ל-${items.length} אירועים` : 'חשבונית לאירוע'}
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1 hover:bg-zinc-900 text-zinc-400 hover:text-white rounded-lg transition-all cursor-pointer disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="shrink-0 p-4 bg-red-500/10 border-b border-red-500/20 text-red-400 text-xs font-semibold text-right">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            save(false)
          }}
          className="flex-1 overflow-y-auto p-6 space-y-5 text-right"
        >
          <div className="space-y-1 p-3 bg-black/40 border border-zinc-900 rounded-xl max-h-36 overflow-y-auto">
            {items.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-3 text-xs">
                <span className="font-bold text-zinc-200 truncate">
                  {i.name} · {formatDate(i.eventDate)}
                </span>
                <Money value={i.total} className="text-zinc-400" />
              </div>
            ))}
            {items.length > 1 && (
              <div className="flex items-center justify-between gap-3 text-xs pt-1.5 mt-1.5 border-t border-zinc-900">
                <span className="font-bold text-zinc-400">סה&quot;כ</span>
                <Money value={total} className="text-zinc-200 font-bold" />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                מספר חשבונית <span className="text-amber-500">*</span>
              </label>
              <input
                type="text"
                dir="ltr"
                autoFocus
                disabled={submitting}
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                תאריך <span className="text-amber-500">*</span>
              </label>
              <DateInput
                disabled={submitting}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm font-semibold"
              />
            </div>
          </div>

          {showAllocationNumber && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                מספר הקצאה <span className="text-zinc-600 normal-case">(חשבוניות ישראל)</span>
              </label>
              <input
                type="text"
                dir="ltr"
                disabled={submitting}
                value={allocationNumber}
                onChange={(e) => setAllocationNumber(e.target.value)}
                className={inputClass}
              />
            </div>
          )}

          <p className="text-[11px] font-semibold text-zinc-500">
            מועד התשלום של האירועים נספר מתאריך החשבונית לפי תנאי התשלום.
          </p>

          <div className="flex items-center justify-between gap-3 pt-4 border-t border-zinc-900">
            {hasInvoice ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => save(true)}
                className="px-3 py-2 text-xs font-bold text-zinc-500 hover:text-red-400 transition-colors cursor-pointer disabled:opacity-50"
              >
                הסר חשבונית
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
              >
                ביטול
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold rounded-xl text-xs shadow-lg shadow-amber-500/10 transition-all cursor-pointer disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>שמור חשבונית</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
