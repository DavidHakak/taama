import Money from '@/components/ledger/Money'
import { formatMoney } from '@/utils/money'
import type { AgingBuckets } from '@/utils/ledger'

// טווחי הגיול בסדר החומרה. האיחור הוא סולם אדום אחד, מעמום לבהיר ככל שהחוב ותיק יותר
// (נבדק מול רקע zinc-950 בבודק הפלטות של dataviz: חד-גוני, בהירות עולה, ניגודיות ≥ 2:1),
// ומה שעוד לא הגיע מועדו באפור ניטרלי.
export const AGING_PARTS: { key: keyof AgingBuckets; label: string; color: string }[] = [
  { key: 'notDue', label: 'עוד לא הגיע מועד', color: '#71717a' },
  { key: 'd1_30', label: '1–30 ימי איחור', color: '#b91c1c' },
  { key: 'd31_60', label: '31–60', color: '#dc2626' },
  { key: 'd61_90', label: '61–90', color: '#f87171' },
  { key: 'd90p', label: '90+', color: '#fca5a5' },
]

/** פס מפולח דק של היתרה הפתוחה לפי ותק האיחור, עם מקרא שמפרט כל חלק */
export default function AgingBar({ aging }: { aging: AgingBuckets }) {
  const total = AGING_PARTS.reduce((sum, p) => sum + aging[p.key], 0)
  if (total <= 0) return null
  const parts = AGING_PARTS.filter((p) => aging[p.key] > 0)

  return (
    <div className="space-y-2.5">
      <div
        role="img"
        aria-label={`גיול היתרה הפתוחה: ${parts.map((p) => `${p.label} ${formatMoney(aging[p.key])}`).join(', ')}`}
        className="flex h-2 w-full gap-[2px]"
      >
        {parts.map((p) => {
          const share = Math.round((aging[p.key] / total) * 100)
          return (
            <div
              key={p.key}
              title={`${p.label}: ${formatMoney(aging[p.key])} (${share}%)`}
              className="h-full rounded-full min-w-[6px]"
              style={{ width: `${(aging[p.key] / total) * 100}%`, backgroundColor: p.color }}
            />
          )
        })}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {parts.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
            {p.label}
            <Money value={aging[p.key]} whole className="text-zinc-200" />
          </span>
        ))}
      </div>
    </div>
  )
}
