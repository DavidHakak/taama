import { itemStateLabel, type LedgerItem } from '@/utils/ledger'

// צבע לכל מצב, בלי צהוב: ירוק שולם, תכלת חלקי, אדום באיחור, סגול עתידי, אפור פתוח
const STATE_STYLES: Record<LedgerItem['state'], string> = {
  paid: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  prepaid: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  partial: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  open: 'bg-zinc-800 text-zinc-100 border-zinc-600',
  overdue: 'bg-red-500/15 text-red-300 border-red-500/40',
  future: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
}

/** תווית מצב התשלום של אירוע: שולם / חלקי / פתוח / באיחור N ימים / עתידי */
export default function PaymentStateBadge({
  item,
  className = '',
}: {
  item: Pick<LedgerItem, 'state' | 'daysOverdue' | 'paid'>
  className?: string
}) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border whitespace-nowrap ${STATE_STYLES[item.state]} ${className}`}
    >
      {itemStateLabel(item)}
    </span>
  )
}
