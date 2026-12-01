'use server'

import { db } from '@/db'
import { profiles } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { createClient as createSupabaseServerClient } from '@/utils/supabase/server'
import { getSubscriptionsForTopic, sendToSubscriptions } from '@/utils/push'
import { validatePushMessage, type PushMessageInput } from '@/utils/push-message'

export type BroadcastInput = PushMessageInput

/**
 * Who a staff message goes to.
 *
 * - `all`      – everyone who left general messages on.
 * - `app`      – the same, but only accounts that opened the installed app.
 * - `selected` – hand-picked accounts, as a personal message: it honours the
 *                customer's "personal messages" switch, not the general one.
 */
export type BroadcastAudience =
  | { kind: 'all' }
  | { kind: 'app' }
  | { kind: 'selected'; userIds: string[] }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_SELECTED = 1000

const NOBODY_REACHABLE: Record<BroadcastAudience['kind'], string> = {
  all: 'אין לקוחות שהפעילו התראות',
  app: 'אין לקוחות עם האפליקציה שהפעילו התראות',
  selected: 'אף אחד מהלקוחות שנבחרו לא יכול לקבל הודעות כרגע',
}

/**
 * Sends a free-form push from staff to customers.
 *
 * The blast radius can be every customer at once, so this verifies
 * approved-staff membership itself instead of trusting the middleware, and
 * refuses anything but an in-app relative path as the destination.
 */
export async function sendCustomBroadcast(
  input: BroadcastInput,
  audience: BroadcastAudience = { kind: 'all' }
) {
  try {
    const supabase = await createSupabaseServerClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return { success: false, error: 'נדרשת התחברות' }
    }

    const [profile] = await db
      .select({ isApproved: profiles.is_approved, isAdmin: profiles.is_admin })
      .from(profiles)
      .where(eq(profiles.id, user.id))
      .limit(1)

    if (!profile || (!profile.isApproved && !profile.isAdmin)) {
      return { success: false, error: 'אין הרשאה לשלוח הודעות' }
    }

    const validated = validatePushMessage(input)
    if (!validated.ok) return { success: false, error: validated.error }
    const { title, body, ctaLabel, url } = validated.message

    let subscriptions
    if (audience?.kind === 'selected') {
      const userIds = Array.isArray(audience.userIds)
        ? [...new Set(audience.userIds.filter((id) => typeof id === 'string' && UUID_RE.test(id)))]
        : []
      if (userIds.length === 0) return { success: false, error: 'יש לבחור לפחות לקוח אחד' }
      if (userIds.length > MAX_SELECTED) {
        return { success: false, error: `אפשר לבחור עד ${MAX_SELECTED} לקוחות בהודעה אחת` }
      }
      subscriptions = await getSubscriptionsForTopic('personal', { userIds })
    } else if (audience?.kind === 'app') {
      subscriptions = await getSubscriptionsForTopic('broadcast', { appOnly: true })
    } else if (audience?.kind === 'all') {
      subscriptions = await getSubscriptionsForTopic('broadcast')
    } else {
      return { success: false, error: 'קהל יעד לא תקין' }
    }

    if (subscriptions.length === 0) {
      return { success: false, error: NOBODY_REACHABLE[audience.kind] }
    }

    const result = await sendToSubscriptions(subscriptions, {
      title,
      body,
      url,
      actionTitle: ctaLabel,
      // Unique per send so consecutive messages stack in the tray instead of one
      // silently overwriting an earlier unread one.
      tag: `taama-broadcast-${Date.now()}`,
    })

    if (result.sent === 0) {
      return { success: false, error: 'ההודעה לא הגיעה לאף מכשיר. ייתכן שהלקוחות הסירו את ההתראות.' }
    }

    return {
      success: true,
      sent: result.sent,
      failed: result.failed,
      devices: subscriptions.length,
      recipients: new Set(subscriptions.map((s) => s.userId)).size,
    }
  } catch (err) {
    console.error('Error sending broadcast:', err)
    return {
      success: false,
      error: err instanceof Error ? err.message : 'שגיאה בשליחת ההודעה',
    }
  }
}
