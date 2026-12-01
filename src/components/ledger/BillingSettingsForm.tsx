'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, Check, Loader2, Percent, Settings2 } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { useCustomDialogs } from '@/hooks/useCustomDialogs'
import { DateInput } from '@/components/ui/DateInput'
import {
  BUSINESS_SETTING_KEYS,
  DEFAULT_BUSINESS_SETTINGS,
  errorMessage,
  fetchBusinessSettings,
  type BusinessSettings,
} from '@/components/ledger/ledgerData'
import { formatDate, todayIso } from '@/utils/dates'

const inputClass =
  'w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white placeholder-zinc-600 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold disabled:opacity-50'
const labelClass = 'block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2'

/**
 * הגדרות העסק לחיוב: סטטוס עוסק ומע"מ, ופרטים שמופיעים בדף החשבון ובתזכורות.
 * המעבר לעוסק מורשה מחיל מע"מ על אירועים מתאריך התחילה ואילך שעוד אין להם חשבונית.
 */
export default function BillingSettingsForm() {
  const router = useRouter()
  const supabase = createClient()
  const { showAlert, showConfirm, CustomDialogs } = useCustomDialogs()

  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [saved, setSaved] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS)
  const [form, setForm] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { admin: false, settings: DEFAULT_BUSINESS_SETTINGS }
    const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
    const settings = await fetchBusinessSettings(supabase)
    return { admin: !!profile?.is_admin, settings }
  }, [supabase])

  useEffect(() => {
    let cancelled = false
    loadAll()
      .then(({ admin, settings }) => {
        if (cancelled) return
        if (!admin) {
          router.push('/dashboard')
          return
        }
        setAllowed(true)
        setSaved(settings)
        setForm(settings)
      })
      .catch((err: unknown) => {
        console.error('Error loading billing settings:', err)
        if (!cancelled) {
          setAllowed(true)
          setError(errorMessage(err, 'שגיאה בטעינת ההגדרות'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [loadAll, router])

  const set = <K extends keyof BusinessSettings>(key: K, value: BusinessSettings[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const becomingLicensed = form.taxStatus === 'licensed' && saved.taxStatus !== 'licensed'

  /** כמה אירועים יקבלו מע"מ: מתאריך התחילה, בלי חשבונית, ועוד בלי מע"מ */
  const countAffected = async (since: string) => {
    const { count, error: countError } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .gte('event_date', since)
      .is('invoice_number', null)
      .eq('vat_rate', 0)
    if (countError) throw countError
    return count ?? 0
  }

  const persist = async (applyVat: boolean) => {
    setSaving(true)
    setError(null)
    try {
      const now = new Date().toISOString()
      const rows = (Object.keys(BUSINESS_SETTING_KEYS) as (keyof BusinessSettings)[]).map((field) => ({
        key: BUSINESS_SETTING_KEYS[field],
        value: String(form[field] ?? '').trim(),
        updated_at: now,
      }))
      const { error: upsertError } = await supabase.from('business_settings').upsert(rows, { onConflict: 'key' })
      if (upsertError) throw upsertError

      let message = 'ההגדרות נשמרו.'
      if (applyVat) {
        const { data, error: rpcError } = await supabase.rpc('apply_vat_from_date', {
          p_rate: form.vatRate,
          p_since: form.licensedSince,
        })
        if (rpcError) throw rpcError
        const count = (data as { count: number }).count
        message = `ההגדרות נשמרו, ומע"מ ${form.vatRate}% הוחל על ${count} אירועים מ-${formatDate(form.licensedSince)}.`
      }
      setSaved(await fetchBusinessSettings(supabase))
      router.refresh()
      showAlert(message, 'הצלחה', 'success')
    } catch (err: unknown) {
      console.error('Error saving billing settings:', err)
      setError(errorMessage(err, 'שגיאה בשמירת ההגדרות'))
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (form.taxStatus === 'licensed') {
      if (!(form.vatRate > 0 && form.vatRate <= 100)) return setError('יש להזין שיעור מע"מ תקין')
      if (!form.licensedSince) return setError('יש לבחור מאיזה תאריך העסק עוסק מורשה')
    }
    if (!becomingLicensed) return persist(false)

    try {
      setSaving(true)
      const affected = await countAffected(form.licensedSince)
      setSaving(false)
      showConfirm(
        `המעבר לעוסק מורשה מ-${formatDate(form.licensedSince)}:\n` +
          (affected > 0
            ? `${affected} אירועים מהתאריך הזה ואילך, שעוד לא הוזנה להם חשבונית, יקבלו מע"מ ${form.vatRate}%. ` +
              'לחברה המחיר שהוזן הוא לפני מע"מ (המע"מ יתווסף), ללקוח פרטי הוא כולל מע"מ.\n'
            : 'אין אירועים קיימים שצריך להחיל עליהם מע"מ.\n') +
          'אירועים חדשים יקבלו מע"מ אוטומטית. להמשיך?',
        () => persist(affected > 0),
        'מעבר לעוסק מורשה'
      )
    } catch (err: unknown) {
      setSaving(false)
      setError(errorMessage(err, 'שגיאה בבדיקת האירועים'))
    }
  }

  if (allowed === null) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
        <p className="text-zinc-400 text-sm">טוען הגדרות...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 text-right max-w-3xl" dir="rtl">
      <div>
        <h1 className="text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
          <Settings2 className="h-8 w-8 text-amber-500" />
          הגדרות עסק ומע&quot;מ
        </h1>
        <p className="text-zinc-400 text-sm mt-1">סטטוס העוסק, ופרטי העסק שמופיעים בדף החשבון ללקוח ובתזכורות התשלום.</p>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">{error}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="bg-zinc-950 border border-zinc-900 rounded-2xl p-6 space-y-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-amber-400">
            <Percent className="h-4 w-4" />
            סטטוס עוסק ומע&quot;מ
          </h2>
          <div className="grid grid-cols-2 gap-2 max-w-md">
            {([
              { value: 'exempt', label: 'עוסק פטור', hint: 'בלי מע"מ — המחיר בהזמנה הוא החיוב' },
              { value: 'licensed', label: 'עוסק מורשה', hint: 'מע"מ על כל אירוע מתאריך התחילה' },
            ] as const).map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={saving}
                onClick={() => set('taxStatus', opt.value)}
                className={`p-3 text-right rounded-xl border transition-all cursor-pointer disabled:opacity-50 ${
                  form.taxStatus === opt.value
                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
                }`}
              >
                <span className="block text-sm font-bold">{opt.label}</span>
                <span className="block text-[11px] font-semibold text-zinc-500 mt-0.5">{opt.hint}</span>
              </button>
            ))}
          </div>

          {form.taxStatus === 'licensed' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>שיעור מע&quot;מ (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  disabled={saving}
                  value={form.vatRate}
                  onChange={(e) => set('vatRate', Number(e.target.value))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>עוסק מורשה מתאריך</label>
                <DateInput
                  disabled={saving}
                  value={form.licensedSince}
                  onChange={(e) => set('licensedSince', e.target.value)}
                  className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm font-semibold"
                />
              </div>
              <p className="sm:col-span-2 text-[11px] font-semibold text-zinc-500 leading-relaxed">
                אירועים שלפני התאריך נשארים בלי מע&quot;מ. לחברה המחיר שמוזן בהזמנה הוא לפני מע&quot;מ, ללקוח פרטי הוא
                כולל מע&quot;מ — ובכל אירוע אפשר לשנות. חשבוניות מס מופקות במערכת החשבוניות שלך; כאן נרשמים המספר,
                התאריך ומספר ההקצאה.
              </p>
            </div>
          )}
          {saved.taxStatus === 'licensed' && saved.licensedSince && (
            <p className="text-xs font-semibold text-zinc-400">
              העסק מוגדר כעוסק מורשה מ-{formatDate(saved.licensedSince)}. היום {formatDate(todayIso())}.
            </p>
          )}
        </section>

        <section className="bg-zinc-950 border border-zinc-900 rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-bold text-amber-400">פרטי העסק לדף החשבון</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>שם העסק</label>
              <input disabled={saving} value={form.businessName} onChange={(e) => set('businessName', e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>{form.taxStatus === 'licensed' ? 'מספר עוסק מורשה' : 'מספר עוסק פטור'}</label>
              <input
                dir="ltr"
                inputMode="numeric"
                disabled={saving}
                value={form.businessTaxId}
                onChange={(e) => set('businessTaxId', e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>טלפון</label>
              <input dir="ltr" disabled={saving} value={form.businessPhone} onChange={(e) => set('businessPhone', e.target.value)} className={`${inputClass} font-mono`} />
            </div>
            <div>
              <label className={labelClass}>מייל</label>
              <input dir="ltr" type="email" disabled={saving} value={form.businessEmail} onChange={(e) => set('businessEmail', e.target.value)} className={inputClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>הוראות תשלום</label>
            <textarea
              rows={3}
              disabled={saving}
              value={form.paymentInstructions}
              onChange={(e) => set('paymentInstructions', e.target.value)}
              placeholder={'למשל:\nהעברה בנקאית: בנק לאומי (10), סניף 123, חשבון 456789\nאו בביט למספר 050-0000000'}
              className={`${inputClass} font-normal resize-y`}
            />
            <p className="text-[11px] font-semibold text-zinc-500 mt-1.5">מופיעות בתחתית דף החשבון ובתזכורות בוואטסאפ ובמייל.</p>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold text-xs rounded-xl shadow-lg shadow-amber-500/10 transition-all cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            שמור הגדרות
          </button>
        </div>
      </form>

      <CustomDialogs />
      {saving && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-zinc-950/85 border border-zinc-900 rounded-2xl p-6 flex flex-col items-center shadow-2xl">
            <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
            <p className="text-zinc-200 text-sm font-bold">שומר הגדרות, אנא המתן...</p>
          </div>
        </div>
      )}
    </div>
  )
}
