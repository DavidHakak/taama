import { overdueColor } from '@/components/ledger/AgingBar'
import { itemStateLabel, type LedgerItem } from '@/utils/ledger'

// תוויות רגועות: רקע כהה וטקסט אפור-לבן, והמצב בנקודה קטנה ועמומה — ירוק כהה לשולם,
// אדום לאיחור. רק איחור מקבל גם רקע אדום כהה, כדי שיבלוט בלי לזרוח. נקודת האיחור בצבע
// טווח הגיול שלו (כמו בפס הגיול), כך שאיחור ותיק בולט יותר מאיחור של כמה ימים
const STATE_STYLES: Record<LedgerItem['state'], { badge: string; dot: string }> = {
  paid: { badge: 'bg-zinc-900 text-zinc-200 border-zinc-700', dot: 'bg-emerald-700' },
  prepaid: { badge: 'bg-zinc-900 text-zinc-200 border-zinc-700', dot: 'bg-emerald-700' },
  partial: { badge: 'bg-zinc-800 text-zinc-100 border-zinc-500', dot: 'bg-zinc-300' },
  open: { badge: 'bg-zinc-900 text-zinc-300 border-zinc-700', dot: 'bg-zinc-500' },
  overdue: { badge: 'bg-red-950/60 text-red-200 border-red-900', dot: 'bg-red-500' },
  future: { badge: 'bg-transparent text-zinc-400 border-zinc-700 border-dashed', dot: 'bg-zinc-600' },
}

/** תווית מצב התשלום של אירוע: שולם / חלקי / פתוח / באיחור N ימים / עתידי */
export default function PaymentStateBadge({
  item,
  className = '',
}: {
  item: Pick<LedgerItem, 'state' | 'daysOverdue' | 'paid'>
  className?: string
}) {
  const style = STATE_STYLES[item.state]
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border whitespace-nowrap ${style.badge} ${className}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full shrink-0 ${style.dot}`}
        style={item.state === 'overdue' ? { backgroundColor: overdueColor(item.daysOverdue) } : undefined}
      />
      {itemStateLabel(item)}
    </span>
  )
}
