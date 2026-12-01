'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Megaphone,
  Send,
  Loader2,
  Bell,
  AlertCircle,
  Users,
  Smartphone,
  UserCheck,
  Search,
  ChevronLeft,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/CustomSelect'
import { useCustomDialogs } from '@/hooks/useCustomDialogs'
import type { PushRecipient } from '@/components/shop-admin/types'
import {
  PUSH_BODY_MAX as BODY_MAX,
  PUSH_CTA_MAX as CTA_MAX,
  PUSH_DESTINATIONS as DESTINATIONS,
  PUSH_TITLE_MAX as TITLE_MAX,
  isInternalPath,
} from '@/utils/push-message'
import { sendCustomBroadcast, type BroadcastAudience } from './actions'

type AudienceKind = BroadcastAudience['kind']

export interface BroadcastSummary {
  customers: number
  customersWithApp: number
  customersWithPush: number
}

const countLabel = (n: number) => (n === 1 ? 'לקוח אחד' : `${n} לקוחות`)
const devicesOf = (list: PushRecipient[]) => list.reduce((sum, r) => sum + r.pushDevices, 0)

export default function BroadcastComposer({
  recipients,
  summary,
  initialSelected,
}: {
  /** Everyone reachable by push right now: not blocked, push on somewhere. */
  recipients: PushRecipient[]
  summary: BroadcastSummary
  /** Accounts to pre-select, e.g. from the send button in the users table. */
  initialSelected: string[]
}) {
  const router = useRouter()
  const { showAlert, showConfirm, CustomDialogs } = useCustomDialogs()

  // Each audience honours its own opt-out: general messages for "all" and
  // "app", personal messages for hand-picked customers.
  const audiences = useMemo(() => {
    const all = recipients.filter((r) => !r.broadcastOptOut)
    return {
      all,
      app: all.filter((r) => r.hasApp),
      selectable: recipients.filter((r) => !r.personalOptOut),
    }
  }, [recipients])

  const preselected = initialSelected.filter((id) => audiences.selectable.some((r) => r.id === id))

  const [audience, setAudience] = useState<AudienceKind>(preselected.length > 0 ? 'selected' : 'all')
  const [selected, setSelected] = useState<Set<string>>(() => new Set(preselected))
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [ctaLabel, setCtaLabel] = useState('פתיחה')
  const [destChoice, setDestChoice] = useState('/')
  const [customUrl, setCustomUrl] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const targets =
    audience === 'all'
      ? audiences.all
      : audience === 'app'
        ? audiences.app
        : audiences.selectable.filter((r) => selected.has(r.id))

  const visibleSelectable = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return audiences.selectable
    return audiences.selectable.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.phone || '').includes(q) ||
        r.email.toLowerCase().includes(q)
    )
  }, [audiences.selectable, search])

  const url = destChoice === 'custom' ? customUrl.trim() : destChoice

  const urlValid = isInternalPath(url)
  const canSend =
    targets.length > 0 &&
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    urlValid &&
    title.length <= TITLE_MAX &&
    body.length <= BODY_MAX &&
    ctaLabel.length <= CTA_MAX

  const previewTitle = useMemo(() => title.trim() || 'כותרת ההודעה', [title])
  const previewBody = useMemo(() => body.trim() || 'כאן יופיע תוכן ההודעה שתשלחו ללקוחות...', [body])
  const previewCta = useMemo(() => ctaLabel.trim() || 'פתיחה', [ctaLabel])

  const singleName = targets.length === 1 ? targets[0].name : null
  const sendLabel =
    audience === 'selected' && singleName ? `שלח ל${singleName}` : `שלח ל${countLabel(targets.length)}`

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const selectVisible = () =>
    setSelected((prev) => new Set([...prev, ...visibleSelectable.map((r) => r.id)]))

  const confirmText = () => {
    if (audience === 'all') return `לשלוח את ההודעה לכל ${countLabel(targets.length)} שהפעילו התראות?`
    if (audience === 'app') return `לשלוח את ההודעה ל${countLabel(targets.length)} שיש להם את האפליקציה?`
    return singleName
      ? `לשלוח את ההודעה ל${singleName}?`
      : `לשלוח את ההודעה ל${countLabel(targets.length)} שבחרת?`
  }

  const handleSend = () => {
    if (!canSend) return
    const target: BroadcastAudience =
      audience === 'selected' ? { kind: 'selected', userIds: targets.map((r) => r.id) } : { kind: audience }

    showConfirm(
      `${confirmText()}\n\nכותרת: ${title.trim()}`,
      async () => {
        try {
          setSubmitting(true)
          const res = await sendCustomBroadcast(
            {
              title: title.trim(),
              body: body.trim(),
              ctaLabel: ctaLabel.trim() || 'פתיחה',
              url,
            },
            target
          )
          if (!res.success) {
            showAlert(res.error || 'שגיאה בשליחת ההודעה', 'שגיאה', 'error')
          } else {
            showAlert(
              `ההודעה נשלחה ל${countLabel(res.recipients ?? 0)} (${res.sent} מכשירים).`,
              'נשלח בהצלחה',
              'success'
            )
            setTitle('')
            setBody('')
            setCtaLabel('פתיחה')
            setDestChoice('/')
            setCustomUrl('')
            router.refresh()
          }
        } catch (err) {
          showAlert(err instanceof Error ? err.message : 'שגיאה בשליחת ההודעה', 'שגיאה', 'error')
        } finally {
          setSubmitting(false)
        }
      },
      'שליחת הודעה ללקוחות'
    )
  }

  return (
    <div className="space-y-6" dir="rtl">
      <CustomDialogs />

      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
          <Megaphone className="h-5 w-5 text-amber-500" />
        </div>
        <div>
          <h1 className="text-xl font-black text-zinc-100 leading-tight">שליחת הודעות ללקוחות</h1>
          <p className="text-xs text-zinc-500 font-semibold mt-0.5">
            שלחו התראה לכל הלקוחות, רק לבעלי האפליקציה, או ללקוחות שתבחרו
          </p>
        </div>
      </div>

      {/* Reach at a glance — the per-customer detail lives in the users table */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-950 border border-zinc-900 rounded-xl text-[11px] font-bold text-zinc-400">
          <Users className="h-3.5 w-3.5 text-zinc-500" />
          {summary.customers} לקוחות רשומים
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-950 border border-zinc-900 rounded-xl text-[11px] font-bold text-zinc-400">
          <Bell className="h-3.5 w-3.5 text-amber-500" />
          {summary.customersWithPush} הפעילו התראות
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-950 border border-zinc-900 rounded-xl text-[11px] font-bold text-zinc-400">
          <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
          {summary.customersWithApp} עם האפליקציה
        </span>
        <Link
          href="/registered-users"
          className="inline-flex items-center gap-0.5 px-2 py-1.5 text-[11px] font-bold text-amber-500 hover:text-amber-400 transition-all"
        >
          פירוט לפי לקוח
          <ChevronLeft className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Form */}
        <div className="lg:col-span-3 space-y-4 bg-zinc-950 border border-zinc-900 rounded-2xl p-5">
          <Field label="למי לשלוח">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <AudienceOption
                active={audience === 'all'}
                disabled={submitting}
                onClick={() => setAudience('all')}
                icon={<Users className="h-4 w-4" />}
                label="כל הלקוחות"
                detail={`${countLabel(audiences.all.length)} · ${devicesOf(audiences.all)} מכשירים`}
              />
              <AudienceOption
                active={audience === 'app'}
                disabled={submitting}
                onClick={() => setAudience('app')}
                icon={<Smartphone className="h-4 w-4" />}
                label="בעלי האפליקציה"
                detail={`${countLabel(audiences.app.length)} · ${devicesOf(audiences.app)} מכשירים`}
              />
              <AudienceOption
                active={audience === 'selected'}
                disabled={submitting}
                onClick={() => setAudience('selected')}
                icon={<UserCheck className="h-4 w-4" />}
                label="לקוחות שאבחר"
                detail={selected.size > 0 ? `נבחרו ${selected.size}` : 'בחירה מהרשימה'}
              />
            </div>
          </Field>

          {audience === 'selected' && (
            <div className="border border-zinc-900 rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 p-2 border-b border-zinc-900 bg-zinc-900/30">
                <div className="relative flex-1">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    disabled={submitting}
                    placeholder="חיפוש שם, טלפון או אימייל"
                    className="w-full pr-9 pl-3 py-2 bg-zinc-950 border border-zinc-900 rounded-lg text-xs font-semibold outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all disabled:opacity-50"
                  />
                </div>
                <button
                  type="button"
                  onClick={selectVisible}
                  disabled={submitting || visibleSelectable.length === 0}
                  className="shrink-0 px-2.5 py-2 text-[11px] font-bold text-zinc-400 hover:text-amber-500 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {search.trim() ? 'בחירת המוצגים' : 'בחירת כולם'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelected(new Set())}
                  disabled={submitting || selected.size === 0}
                  className="shrink-0 px-2.5 py-2 text-[11px] font-bold text-zinc-400 hover:text-rose-400 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  ניקוי
                </button>
              </div>

              <ul className="max-h-72 overflow-y-auto divide-y divide-zinc-900">
                {visibleSelectable.length === 0 && (
                  <li className="p-4 text-center text-[11px] font-semibold text-zinc-500">
                    {audiences.selectable.length === 0
                      ? 'עדיין אין לקוחות שהפעילו התראות'
                      : 'אין לקוחות שמתאימים לחיפוש'}
                  </li>
                )}
                {visibleSelectable.map((r) => (
                  <li key={r.id}>
                    <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-zinc-900/40 transition-colors">
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onChange={() => toggle(r.id)}
                        disabled={submitting}
                        className="h-4 w-4 accent-amber-500 shrink-0 cursor-pointer"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-zinc-100 truncate">{r.name}</p>
                        {r.phone && (
                          <p className="text-[11px] font-mono text-zinc-500" dir="ltr">
                            {r.phone}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {r.isStaff && (
                          <span className="px-1.5 py-0.5 bg-zinc-900 text-zinc-400 border border-zinc-800 text-[11px] font-bold rounded-md">
                            צוות
                          </span>
                        )}
                        {r.hasApp && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[11px] font-bold rounded-md">
                            <Smartphone className="h-3 w-3" />
                            אפליקציה
                          </span>
                        )}
                        {r.pushDevices > 1 && (
                          <span className="text-[11px] font-bold text-zinc-500">{r.pushDevices} מכשירים</span>
                        )}
                      </div>
                    </label>
                  </li>
                ))}
              </ul>

              <p className="px-3 py-2 border-t border-zinc-900 text-[11px] text-zinc-500 font-medium">
                ברשימה מופיעים רק מי שהפעילו התראות ולא כיבו הודעות אישיות.
              </p>
            </div>
          )}

          <Field label="כותרת ההודעה" hint={`${title.length}/${TITLE_MAX}`}>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting}
              maxLength={TITLE_MAX}
              placeholder="לדוגמה: מבצע חדש לשבת!"
              className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-900 rounded-xl text-xs font-semibold outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all disabled:opacity-50"
            />
          </Field>

          <Field label="תוכן ההודעה" hint={`${body.length}/${BODY_MAX}`}>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={submitting}
              maxLength={BODY_MAX}
              rows={4}
              placeholder="פרטו את ההודעה שתופיע ללקוחות..."
              className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-900 rounded-xl text-xs font-semibold outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all resize-none disabled:opacity-50"
            />
          </Field>

          <Field label="טקסט הכפתור (CTA)" hint={`${ctaLabel.length}/${CTA_MAX}`}>
            <input
              type="text"
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              disabled={submitting}
              maxLength={CTA_MAX}
              placeholder="לדוגמה: הזמן כעת"
              className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-900 rounded-xl text-xs font-semibold outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all disabled:opacity-50"
            />
          </Field>

          <Field label="לאן ההודעה מפנה">
            <CustomSelect
              options={DESTINATIONS}
              value={destChoice}
              onChange={setDestChoice}
              disabled={submitting}
              isSearchable={false}
            />
          </Field>

          {destChoice === 'custom' && (
            <Field label="נתיב פנימי">
              <input
                type="text"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                disabled={submitting}
                placeholder="/example"
                dir="ltr"
                className={`w-full px-4 py-2.5 bg-zinc-950 border rounded-xl text-xs font-semibold outline-none focus:ring-1 transition-all disabled:opacity-50 text-left ${
                  customUrl && !urlValid
                    ? 'border-rose-500/40 focus:border-rose-500 focus:ring-rose-500'
                    : 'border-zinc-900 focus:border-amber-500 focus:ring-amber-500'
                }`}
              />
              {customUrl && !urlValid && (
                <p className="mt-1.5 text-[11px] font-bold text-rose-500 flex items-center gap-1">
                  <AlertCircle className="h-3 w-3" />
                  הנתיב חייב להתחיל ב-/ ולהיות פנימי לאתר
                </p>
              )}
            </Field>
          )}

          <button
            onClick={handleSend}
            disabled={!canSend || submitting}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold bg-amber-500 text-pure-white hover:bg-amber-600 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {submitting ? 'שולח...' : sendLabel}
          </button>
        </div>

        {/* Live preview */}
        <div className="lg:col-span-2 space-y-3">
          <p className="text-[11px] font-black text-zinc-500 px-1">תצוגה מקדימה</p>
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-lg">
            <div className="flex items-start gap-3">
              <img
                src="/icon-192x192.png"
                alt=""
                className="h-10 w-10 rounded-lg object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-1">
                  <Bell className="h-3 w-3 text-zinc-500 shrink-0" />
                  <span className="text-[10px] font-bold text-zinc-500 truncate">קייטרינג טעמא · עכשיו</span>
                </div>
                <h3 className="text-sm font-black text-zinc-100 leading-snug break-words">
                  {previewTitle}
                </h3>
                <p className="text-xs text-zinc-400 font-medium mt-0.5 leading-relaxed break-words whitespace-pre-line">
                  {previewBody}
                </p>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-zinc-800 flex justify-end">
              <span className="text-[11px] font-black text-amber-500 uppercase tracking-wide">
                {previewCta}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-zinc-500 font-medium px-1 leading-relaxed">
            כך תיראה ההתראה בערך במכשיר. המראה המדויק משתנה בין מכשירים ומערכות הפעלה.
          </p>
        </div>
      </div>
    </div>
  )
}

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-[11px] font-black text-zinc-500">{label}</label>
        {hint && <span className="text-[10px] font-bold text-zinc-650">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

function AudienceOption({
  active,
  disabled,
  onClick,
  icon,
  label,
  detail,
}: {
  active: boolean
  disabled: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
  detail: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`flex items-center gap-2.5 p-3 rounded-xl border text-right transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        active
          ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
          : 'bg-zinc-950 border-zinc-900 text-zinc-400 hover:text-zinc-200 hover:border-zinc-800'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-black">{label}</span>
        <span className={`block text-[11px] font-semibold mt-0.5 ${active ? 'text-amber-500/80' : 'text-zinc-500'}`}>
          {detail}
        </span>
      </span>
    </button>
  )
}
