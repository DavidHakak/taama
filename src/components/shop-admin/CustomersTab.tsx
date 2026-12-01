'use client'

import React, { useMemo, useState } from 'react'
import {
  Activity,
  Bell,
  BellOff,
  Lock,
  Megaphone,
  Monitor,
  Search,
  Send,
  Smartphone,
  Unlock,
  Users,
} from 'lucide-react'
import { toggleUserBlock } from '@/app/(dashboard)/shop-admin/actions'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { RegisteredUser, RegisteredUsersStats } from './types'
import { useAdminPage } from './AdminPageClient'
import { formatDate } from '@/utils/dates'

interface CustomersTabProps {
  customers: RegisteredUser[]
  stats: RegisteredUsersStats
  setGlobalLoading?: (loading: boolean) => void
}

type Filter = 'all' | 'app' | 'no-app' | 'push'

const PLATFORM_LABELS: Record<string, string> = {
  ios: 'אייפון',
  android: 'אנדרואיד',
  desktop: 'מחשב',
}

const FILTERS: { value: Filter; label: string; match: (u: RegisteredUser) => boolean }[] = [
  { value: 'all', label: 'הכול', match: () => true },
  { value: 'app', label: 'עם האפליקציה', match: (u) => !!u.app },
  { value: 'no-app', label: 'בלי האפליקציה', match: (u) => !u.app },
  { value: 'push', label: 'עם התראות', match: (u) => u.pushDevices > 0 },
]

/** Why a customer can't get a personal message, or null when they can. */
function messageBlocker(u: RegisteredUser): string | null {
  if (u.is_blocked) return 'המשתמש חסום'
  if (u.pushDevices === 0) return 'לא הפעיל התראות באף מכשיר'
  if (u.personalOptOut) return 'כיבה את ההודעות האישיות'
  return null
}

export default function CustomersTab({
  customers,
  stats,
  setGlobalLoading: propSetGlobalLoading,
}: CustomersTabProps) {
  const { setGlobalLoading: contextSetGlobalLoading } = useAdminPage()
  const setGlobalLoading = propSetGlobalLoading || contextSetGlobalLoading
  const router = useRouter()

  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const visible = useMemo(() => {
    const match = FILTERS.find((f) => f.value === filter)!.match
    const q = query.trim().toLowerCase()
    return customers.filter(
      (c) =>
        match(c) &&
        (!q ||
          (c.full_name || '').toLowerCase().includes(q) ||
          (c.phone || '').includes(q) ||
          c.email.toLowerCase().includes(q))
    )
  }, [customers, filter, query])

  const appShare = stats.customers ? Math.round((stats.customersWithApp / stats.customers) * 100) : 0

  return (
    <div className="space-y-6">
      {/* App & push numbers, customers only */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Smartphone className="h-4 w-4 text-amber-500" />}
          label="לקוחות עם האפליקציה"
          value={stats.customersWithApp}
          hint={`מתוך ${stats.customers} לקוחות רשומים · ${appShare}%`}
        />
        <StatCard
          icon={<Users className="h-4 w-4 text-amber-500" />}
          label="מכשירים עם האפליקציה"
          value={stats.appDevices}
          hint={`${stats.guestAppDevices} מהם של אורחים שלא התחברו`}
        />
        <StatCard
          icon={<Bell className="h-4 w-4 text-amber-500" />}
          label="לקוחות עם התראות"
          value={stats.customersWithPush}
          hint="אפשר לשלוח להם הודעה אישית"
        />
        <StatCard
          icon={<Activity className="h-4 w-4 text-amber-500" />}
          label="פתחו את האפליקציה ב-30 יום"
          value={stats.activeAppDevices30d}
          hint="מכשירים פעילים"
        />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold text-white">משתמשים רשומים</h2>
          <Link
            href="/broadcast"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs font-bold text-amber-500 hover:bg-amber-500/15 transition-all"
          >
            <Megaphone className="h-3.5 w-3.5" />
            שליחת הודעה
          </Link>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <div className="flex gap-1.5 overflow-x-auto">
            {FILTERS.map((f) => {
              const count = customers.filter(f.match).length
              return (
                <button
                  key={f.value}
                  onClick={() => setFilter(f.value)}
                  className={`shrink-0 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                    filter === f.value
                      ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                      : 'bg-zinc-950 border-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {f.label} ({count})
                </button>
              )
            })}
          </div>
          <div className="relative sm:w-56">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="חיפוש שם, טלפון או אימייל"
              className="w-full pr-9 pl-3 py-2 bg-zinc-950 border border-zinc-900 rounded-xl text-xs font-semibold text-zinc-200 outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all"
            />
          </div>
        </div>
      </div>

      <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-x-auto shadow-xl">
        <table className="w-full text-right border-collapse">
          <thead>
            <tr className="border-b border-zinc-900 bg-zinc-950/40 text-zinc-400 text-xs font-bold uppercase tracking-wider">
              <th className="py-4 px-6">שם מלא</th>
              <th className="py-4 px-6">טלפון</th>
              <th className="py-4 px-6">אימייל</th>
              <th className="py-4 px-6">הרשאות</th>
              <th className="py-4 px-6">אפליקציה</th>
              <th className="py-4 px-6">התראות</th>
              <th className="py-4 px-6 text-left">חסימה מצ&apos;קאאוט</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
            {visible.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 px-6 text-center text-xs font-semibold text-zinc-500">
                  אין משתמשים שמתאימים לסינון
                </td>
              </tr>
            )}
            {visible.map((c) => {
              const blocker = messageBlocker(c)
              return (
                <tr key={c.id} className="hover:bg-zinc-900/10 transition-colors">
                  <td className="py-4 px-6 font-bold text-zinc-100 whitespace-nowrap">{c.full_name || 'לקוח ללא שם'}</td>
                  <td className="py-4 px-6 font-mono font-medium whitespace-nowrap">{c.phone || '-'}</td>
                  <td className="py-4 px-6 font-medium text-zinc-400">{c.email}</td>
                  <td className="py-4 px-6">
                    <div className="flex gap-1.5">
                      {c.is_admin && <span className="px-2 py-0.5 bg-yellow-500/10 text-yellow-400 border border-yellow-500/20 text-[11px] font-bold rounded-md whitespace-nowrap">אדמין</span>}
                      {c.is_approved && <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[11px] font-bold rounded-md whitespace-nowrap">מנהל קייטרינג</span>}
                      {!c.is_admin && !c.is_approved && <span className="px-2 py-0.5 bg-zinc-900 text-zinc-400 border border-zinc-800 text-[11px] font-bold rounded-md whitespace-nowrap">לקוח B2C</span>}
                    </div>
                  </td>

                  {/* Installed app */}
                  <td className="py-4 px-6">
                    {c.app ? (
                      <div className="space-y-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[11px] font-bold rounded-md whitespace-nowrap">
                          {c.app.platforms.includes('desktop') && c.app.platforms.length === 1 ? (
                            <Monitor className="h-3 w-3" />
                          ) : (
                            <Smartphone className="h-3 w-3" />
                          )}
                          {c.app.platforms.map((p) => PLATFORM_LABELS[p] ?? p).join(' + ')}
                        </span>
                        <p className="text-[11px] text-zinc-500 font-medium whitespace-nowrap">
                          נפתחה לאחרונה {formatDate(c.app.lastSeenAt)}
                        </p>
                      </div>
                    ) : (
                      <span className="text-[11px] font-semibold text-zinc-600 whitespace-nowrap">לא מותקנת</span>
                    )}
                  </td>

                  {/* Push status + personal message */}
                  <td className="py-4 px-6">
                    <div className="flex items-center gap-2">
                      {c.pushDevices > 0 && !c.personalOptOut ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-500/10 text-amber-500 border border-amber-500/20 text-[11px] font-bold rounded-md whitespace-nowrap">
                          <Bell className="h-3 w-3" />
                          {c.pushDevices === 1 ? 'פעילות' : `${c.pushDevices} מכשירים`}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-600 whitespace-nowrap">
                          <BellOff className="h-3 w-3" />
                          {c.pushDevices > 0 ? 'כיבה הודעות אישיות' : 'כבויות'}
                        </span>
                      )}
                      {blocker ? (
                        <span
                          title={blocker}
                          aria-label={`אי אפשר לשלוח הודעה: ${blocker}`}
                          className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 opacity-30 cursor-not-allowed"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <Link
                          href={`/broadcast?to=${c.id}`}
                          title="שליחת הודעה אישית"
                          aria-label={`שליחת הודעה אישית ל${c.full_name || c.email}`}
                          className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-amber-500 hover:border-amber-500/40 transition-all"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  </td>

                  <td className="py-4 px-6 text-left">
                    <button
                      onClick={async () => {
                        setGlobalLoading(true)
                        try {
                          const res = await toggleUserBlock(c.id, !c.is_blocked)
                          if (res && res.success) {
                            router.refresh()
                          }
                        } catch (err) {
                          console.error(err)
                        } finally {
                          setGlobalLoading(false)
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-xs font-bold transition-all cursor-pointer ${c.is_blocked
                        ? 'bg-rose-500/10 hover:bg-rose-500/15 border-rose-500/20 text-rose-400'
                        : 'bg-zinc-900 hover:bg-zinc-850 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                    >
                      {c.is_blocked ? (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          <span>חסום</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          <span>פעיל</span>
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

    </div>
  )
}

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode
  label: string
  value: number
  hint: string
}) {
  return (
    <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4">
      <div className="flex items-center gap-2 mb-2">
        {icon}
        <span className="text-[11px] font-bold text-zinc-400">{label}</span>
      </div>
      <p className="text-2xl font-black text-zinc-100 leading-none">{value}</p>
      <p className="text-[11px] text-zinc-500 font-medium mt-1.5">{hint}</p>
    </div>
  )
}
