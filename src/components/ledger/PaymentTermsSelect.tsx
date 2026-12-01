'use client'

import { useState } from 'react'
import {
  PAYMENT_TERMS_PRESETS,
  buildPaymentTermsCode,
  describePaymentTerms,
  formatPaymentTerms,
  parsePaymentTerms,
} from '@/utils/ledger'

interface PaymentTermsSelectProps {
  /** קוד התנאים, או null = "כמו הלקוח" (רק כש-inheritFrom מוגדר) */
  value: string | null
  onChange: (value: string | null) => void
  /** התנאים של הלקוח: מוסיף אפשרות "כמו הלקוח" שערכה null */
  inheritFrom?: string | null
  disabled?: boolean
}

const isPreset = (code: string | null) => !!code && PAYMENT_TERMS_PRESETS.some((p) => p.code === code)

const chipClass = (selected: boolean) =>
  `px-3 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
    selected
      ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
      : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
  }`

/** בחירת תנאי תשלום: מיידי, שוטף, שוטף+N או N יום, וגם ערך מותאם */
export default function PaymentTermsSelect({ value, onChange, inheritFrom, disabled }: PaymentTermsSelectProps) {
  const inheriting = inheritFrom !== undefined && value === null
  const [customOpen, setCustomOpen] = useState(!inheriting && !!value && !isPreset(value))
  const parsed = parsePaymentTerms(value)
  const [customKind, setCustomKind] = useState<'eom' | 'net'>(parsed?.kind === 'net' ? 'net' : 'eom')
  const [customDays, setCustomDays] = useState(parsed && parsed.kind !== 'immediate' ? String(parsed.days) : '')

  const applyCustom = (kind: 'eom' | 'net', daysText: string) => {
    setCustomKind(kind)
    setCustomDays(daysText)
    const days = Number(daysText)
    if (daysText !== '' && Number.isInteger(days) && days >= 0 && days <= 365) {
      onChange(kind === 'eom' ? buildPaymentTermsCode({ kind: 'eom', days }) : buildPaymentTermsCode({ kind: 'net', days: Math.max(days, 1) }))
    }
  }

  const effective = inheriting ? inheritFrom : value
  const description = describePaymentTerms(effective)

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {inheritFrom !== undefined && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setCustomOpen(false)
              onChange(null)
            }}
            className={chipClass(inheriting)}
          >
            כמו הלקוח ({formatPaymentTerms(inheritFrom)})
          </button>
        )}
        {PAYMENT_TERMS_PRESETS.map((preset) => (
          <button
            key={preset.code}
            type="button"
            disabled={disabled}
            onClick={() => {
              setCustomOpen(false)
              onChange(preset.code)
            }}
            className={chipClass(!inheriting && !customOpen && value === preset.code)}
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setCustomOpen(true)
            if (customDays) applyCustom(customKind, customDays)
          }}
          className={chipClass(customOpen)}
        >
          אחר…
        </button>
      </div>

      {customOpen && (
        <div className="flex flex-wrap items-center gap-2 p-2.5 bg-black/40 border border-zinc-900 rounded-xl">
          <div className="flex gap-1">
            {([
              { kind: 'eom', label: 'שוטף +' },
              { kind: 'net', label: 'ימים מהאירוע' },
            ] as const).map((opt) => (
              <button
                key={opt.kind}
                type="button"
                disabled={disabled}
                onClick={() => applyCustom(opt.kind, customDays)}
                className={chipClass(customKind === opt.kind)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <input
            type="number"
            min={0}
            max={365}
            inputMode="numeric"
            disabled={disabled}
            value={customDays}
            onChange={(e) => applyCustom(customKind, e.target.value)}
            placeholder="מספר ימים"
            className="w-28 px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white placeholder-zinc-600 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none text-right font-semibold disabled:opacity-50"
          />
        </div>
      )}

      {description && <p className="text-[11px] font-semibold text-zinc-500">{description}</p>}
    </div>
  )
}
