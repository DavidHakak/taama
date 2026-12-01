import { itemStateLabel, type LedgerItem } from '@/utils/ledger'

const STATE_STYLES: Record<LedgerItem['state'], string> = {
  paid: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  prepaid: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  partial: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  open: 'bg-zinc-900/60 text-zinc-300 border-zinc-800',
  overdue: 'bg-red-500/10 text-red-400 border-red-500/20',
  future: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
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
      className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold border whitespace-nowrap ${STATE_STYLES[item.state]} ${className}`}
    >
      {itemStateLabel(item)}
    </span>
  )
}
