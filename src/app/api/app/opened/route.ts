import { NextResponse } from 'next/server'
import { sql } from 'drizzle-orm'
import { createClient } from '@/utils/supabase/server'
import { db } from '@/db'
import { appInstalls } from '@/db/schema'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PLATFORMS = new Set(['ios', 'android', 'desktop'])

/**
 * Called by the installed app (never the browser tab) when it opens.
 *
 * Open to guests on purpose: an install counts before the visitor logs in, and
 * the device is tied to their account the first time they open it logged in.
 */
export async function POST(request: Request) {
  let deviceId: unknown
  let platform: unknown
  try {
    const body = await request.json()
    deviceId = body?.deviceId
    platform = body?.platform
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (typeof deviceId !== 'string' || !UUID_RE.test(deviceId)) {
    return NextResponse.json({ error: 'Malformed device id' }, { status: 400 })
  }
  if (typeof platform !== 'string' || !PLATFORMS.has(platform)) {
    return NextResponse.json({ error: 'Unknown platform' }, { status: 400 })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  try {
    await db
      .insert(appInstalls)
      .values({
        device_id: deviceId,
        user_id: user?.id ?? null,
        platform,
        user_agent: request.headers.get('user-agent')?.slice(0, 400) ?? null,
      })
      .onConflictDoUpdate({
        target: appInstalls.device_id,
        set: {
          last_seen_at: new Date(),
          platform,
          // Logging out inside the app keeps the device on the account it
          // belonged to; logging in as someone else moves it.
          user_id: sql`coalesce(excluded.user_id, ${appInstalls.user_id})`,
        },
      })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('Failed to record app open:', err)
    return NextResponse.json({ error: 'Could not record app open' }, { status: 500 })
  }
}
