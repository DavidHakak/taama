'use client'

import { useState } from 'react'
import { formatMoney } from '@/utils/money'
import type { ForecastBucket } from '@/utils/ledger'

// שתי סדרות בגווני אפור רגועים, נבדלות בבהירות (נבדקו בבודק הפלטות של dataviz מול
// רקע zinc-950: מדרג בהירות ברור וניגודיות מספיקה). המקרא, החלון בריחוף והטבלה נושאים
// את הזיהוי, כך שהוא לא נשען על הצבע לבדו
const SERIES = {
  open: { label: 'יתרות לפי מועד התשלום', color: '#d4d4d8' },
  checks: { label: "צ'קים לפירעון", color: '#71717a' },
} as const

const BAR_AREA = 160 // px

/** תווית קצרה לציר: 12,400 → ₪12.4K */
function compact(agorot: number): string {
  const shekels = agorot / 100
  if (shekels >= 1000) return `₪${(shekels / 1000).toFixed(shekels >= 10000 ? 0 : 1)}K`
  return `₪${Math.round(shekels)}`
}

/** עמודות לפי חודש: כמה כסף צפוי להיכנס, עם פירוט במעבר עכבר או בפוקוס */
export default function ForecastChart({ buckets }: { buckets: ForecastBucket[] }) {
  const [active, setActive] = useState<string | null>(null)
  const max = Math.max(...buckets.map((b) => b.open + b.checks), 0)

  if (max <= 0) {
    return <p className="text-sm text-zinc-500 py-8 text-center">אין כרגע כסף פתוח לגבייה.</p>
  }

  const gridValues = [max, max / 2]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
        {Object.values(SERIES).map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
            {s.label}
          </span>
        ))}
      </div>

      <div className="relative overflow-x-auto pb-1">
        <div className="relative min-w-[560px]" style={{ height: BAR_AREA + 56 }}>
          {/* gridlines */}
          {gridValues.map((value) => (
            <div
              key={value}
              className="absolute inset-x-0 border-t border-zinc-800/70"
              style={{ top: 24 + (1 - value / max) * BAR_AREA }}
            >
              <span className="absolute -top-2.5 left-0 text-[10px] font-semibold text-zinc-500 bg-zinc-950 pr-1 tabular-nums" dir="ltr">
                {compact(value)}
              </span>
            </div>
          ))}
          <div className="absolute inset-x-0 border-t border-zinc-700" style={{ top: 24 + BAR_AREA }} />

          <div className="absolute inset-x-0 top-0 flex items-end justify-around px-10" style={{ height: 24 + BAR_AREA }}>
            {buckets.map((bucket) => {
              const total = bucket.open + bucket.checks
              const openHeight = (bucket.open / max) * BAR_AREA
              const checksHeight = (bucket.checks / max) * BAR_AREA
              const isActive = active === bucket.key
              return (
                <div
                  key={bucket.key}
                  tabIndex={total > 0 ? 0 : -1}
                  onMouseEnter={() => setActive(bucket.key)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(bucket.key)}
                  onBlur={() => setActive(null)}
                  aria-label={`${bucket.label}: ${formatMoney(total)}`}
                  className="relative flex flex-col items-center justify-end h-full w-14 outline-none cursor-default"
                >
                  {total > 0 && (
                    <span className="mb-1 text-[11px] font-bold text-zinc-200 tabular-nums" dir="ltr">
                      {compact(total)}
                    </span>
                  )}
                  {/* the column grows from the baseline: checks on top of open balances, 2px surface gap */}
                  <div className="flex flex-col items-center gap-[2px] w-6">
                    {checksHeight > 0 && (
                      <div
                        className={`w-full rounded-t-[4px] transition-opacity ${active && !isActive ? 'opacity-50' : ''}`}
                        style={{ height: Math.max(checksHeight, 2), backgroundColor: SERIES.checks.color }}
                      />
                    )}
                    {openHeight > 0 && (
                      <div
                        className={`w-full ${checksHeight > 0 ? '' : 'rounded-t-[4px]'} transition-opacity ${active && !isActive ? 'opacity-50' : ''}`}
                        style={{ height: Math.max(openHeight, 2), backgroundColor: SERIES.open.color }}
                      />
                    )}
                  </div>

                  {isActive && total > 0 && (
                    <div className="absolute bottom-full mb-2 z-20 w-52 p-3 bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl text-right pointer-events-none">
                      <p className="text-xs font-bold text-zinc-100 mb-1.5">{bucket.label}</p>
                      {bucket.open > 0 && (
                        <p className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-400">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: SERIES.open.color }} />
                            {bucket.entries.length} אירועים
                          </span>
                          <span dir="ltr" className="text-zinc-200 tabular-nums">{formatMoney(bucket.open)}</span>
                        </p>
                      )}
                      {bucket.checks > 0 && (
                        <p className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-400">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: SERIES.checks.color }} />
                            {bucket.checkEntries.length} צ&apos;קים
                          </span>
                          <span dir="ltr" className="text-zinc-200 tabular-nums">{formatMoney(bucket.checks)}</span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* x-axis labels */}
          <div className="absolute inset-x-0 flex justify-around px-10" style={{ top: 24 + BAR_AREA + 6 }}>
            {buckets.map((bucket) => (
              <span
                key={bucket.key}
                className={`w-14 text-center text-[11px] font-semibold leading-tight ${bucket.key === 'overdue' ? 'text-zinc-200 font-bold' : 'text-zinc-400'}`}
              >
                {bucket.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
