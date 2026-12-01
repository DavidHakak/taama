// Server-only: every registered account with its installed-app and push status.
// Shared by the registered-users table and the broadcast composer.

import { db } from '@/db'
import { appInstalls, notificationPreferences, profiles, pushSubscriptions } from '@/db/schema'
import { and, desc, eq, inArray } from 'drizzle-orm'
import type { RegisteredUser } from '@/components/shop-admin/types'

type Platform = 'ios' | 'android' | 'desktop'

export interface InstallRow {
  userId: string | null
  lastSeenAt: Date
}

export async function loadAccountReach(): Promise<{
  accounts: RegisteredUser[]
  /** Every installed-app device, guests included. */
  installs: InstallRow[]
}> {
  // Every table here is small (one row per user or device), so one read each
  // and a merge in memory is simpler than a grouped join.
  const [users, installs, subscriptions, optOuts] = await Promise.all([
    db.select().from(profiles).orderBy(desc(profiles.created_at)),
    db
      .select({
        userId: appInstalls.user_id,
        platform: appInstalls.platform,
        firstSeenAt: appInstalls.first_seen_at,
        lastSeenAt: appInstalls.last_seen_at,
      })
      .from(appInstalls),
    db.select({ userId: pushSubscriptions.user_id }).from(pushSubscriptions),
    db
      .select({ userId: notificationPreferences.user_id, topic: notificationPreferences.topic })
      .from(notificationPreferences)
      .where(
        and(
          inArray(notificationPreferences.topic, ['personal', 'broadcast']),
          eq(notificationPreferences.enabled, false)
        )
      ),
  ])

  const appByUser = new Map<string, NonNullable<RegisteredUser['app']>>()
  for (const row of installs) {
    if (!row.userId) continue
    const firstSeenAt = row.firstSeenAt.toISOString()
    const lastSeenAt = row.lastSeenAt.toISOString()
    const platform = row.platform as Platform
    const app = appByUser.get(row.userId)
    if (!app) {
      appByUser.set(row.userId, { platforms: [platform], devices: 1, firstSeenAt, lastSeenAt })
      continue
    }
    app.devices++
    if (!app.platforms.includes(platform)) app.platforms.push(platform)
    if (firstSeenAt < app.firstSeenAt) app.firstSeenAt = firstSeenAt
    if (lastSeenAt > app.lastSeenAt) app.lastSeenAt = lastSeenAt
  }

  const pushByUser = new Map<string, number>()
  for (const { userId } of subscriptions) {
    pushByUser.set(userId, (pushByUser.get(userId) ?? 0) + 1)
  }

  const optedOut = new Set(optOuts.map((r) => `${r.userId}:${r.topic}`))

  const accounts: RegisteredUser[] = users.map((u) => ({
    id: u.id,
    email: u.email,
    full_name: u.full_name,
    phone: u.phone,
    is_admin: u.is_admin,
    is_approved: u.is_approved,
    is_blocked: u.is_blocked,
    app: appByUser.get(u.id) ?? null,
    pushDevices: pushByUser.get(u.id) ?? 0,
    personalOptOut: optedOut.has(`${u.id}:personal`),
    broadcastOptOut: optedOut.has(`${u.id}:broadcast`),
  }))

  return {
    accounts,
    installs: installs.map((i) => ({ userId: i.userId, lastSeenAt: i.lastSeenAt })),
  }
}

/** Staff accounts: dashboard users and admins, as opposed to customers. */
export const isStaff = (u: Pick<RegisteredUser, 'is_admin' | 'is_approved'>) =>
  u.is_admin || u.is_approved
