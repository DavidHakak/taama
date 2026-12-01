// Server-only permission checks for staff actions.
//
// A server action is a public endpoint: anyone who can load a page that
// imports its module can call it, whatever the screen shows. The checkout
// page, open to every logged-in customer, imports the shop-admin actions (for
// coupons), so every staff action must check the caller itself.

import { db } from '@/db'
import { profiles } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { createClient } from '@/utils/supabase/server'

/** The logged-in user when they are approved staff or an admin, else null. */
export async function getStaffUser(): Promise<{ id: string; isAdmin: boolean } | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const [profile] = await db
    .select({ isApproved: profiles.is_approved, isAdmin: profiles.is_admin })
    .from(profiles)
    .where(eq(profiles.id, user.id))
    .limit(1)

  if (!profile || (!profile.isApproved && !profile.isAdmin)) return null
  return { id: user.id, isAdmin: profile.isAdmin }
}

/**
 * `null` when the caller is staff; otherwise the failure the action returns.
 * A failed check denies — it never lets the action through.
 */
export async function denyUnlessStaff(): Promise<{ success: false; error: string } | null> {
  try {
    return (await getStaffUser()) ? null : { success: false, error: 'אין הרשאה לפעולה זו' }
  } catch (err) {
    console.error('Staff permission check failed:', err)
    return { success: false, error: 'בדיקת ההרשאה נכשלה, נסו שוב' }
  }
}
