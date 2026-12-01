'use client'

import { useEffect } from 'react'
import { createClient } from '@/utils/supabase/client'
import { detectPlatform, detectStandalone } from '@/utils/app-platform'

const DEVICE_KEY = 'taama-app-device-id'
const LAST_REPORT_KEY = 'taama-app-last-report'
// Often enough for "last opened" to be useful, rare enough to cost nothing.
const REPORT_EVERY_MS = 6 * 60 * 60 * 1000

/** A stable id for this installed app, kept in the app's own storage. */
function getDeviceId(): string | null {
  try {
    let id = window.localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = window.crypto.randomUUID()
      window.localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return null
  }
}

function isDue(who: string) {
  try {
    const last = JSON.parse(window.localStorage.getItem(LAST_REPORT_KEY) || '{}') as {
      who?: string
      at?: number
    }
    // A login inside the app reports right away, so the device joins the account.
    return last.who !== who || !last.at || Date.now() - last.at > REPORT_EVERY_MS
  } catch {
    return true
  }
}

function remember(who: string) {
  try {
    window.localStorage.setItem(LAST_REPORT_KEY, JSON.stringify({ who, at: Date.now() }))
  } catch {
    /* the next open will simply report again */
  }
}

let inFlightFor: string | null = null

async function report(who: string) {
  if (inFlightFor === who || !isDue(who)) return
  const deviceId = getDeviceId()
  if (!deviceId) return

  inFlightFor = who
  try {
    const res = await fetch('/api/app/opened', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, platform: detectPlatform() }),
    })
    if (res.ok) remember(who)
  } catch {
    /* offline — try again on the next open */
  } finally {
    inFlightFor = null
  }
}

/**
 * Tells the server this device runs the installed app, and who is logged in
 * on it. Does nothing in an ordinary browser tab. Renders nothing.
 */
export default function AppOpenTracker() {
  useEffect(() => {
    if (!detectStandalone()) return

    const supabase = createClient()
    // Fires once straight away with the current session, then on every login
    // and logout.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void report(session?.user?.id ?? 'guest')
    })

    return () => subscription.unsubscribe()
  }, [])

  return null
}
