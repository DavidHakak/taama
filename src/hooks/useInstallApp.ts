'use client'

import { useCallback, useState, useSyncExternalStore } from 'react'
import { detectIOS, detectStandalone } from '@/utils/app-platform'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'ios' | 'unavailable'

type InstallState = {
  hasNativePrompt: boolean
  installed: boolean
  isIOS: boolean
  isStandalone: boolean
  /** The visitor said so, or their account already opened the app on some device. */
  knownInstalled: boolean
}

// Chrome fires `beforeinstallprompt` once — usually before React has mounted —
// and the event can only be consumed once. We keep it in a small module-level
// store so every consumer (the popup, the header button) shares the same event
// instead of racing for it.
let deferredPrompt: BeforeInstallPromptEvent | null = null
let appInstalled = false

const listeners = new Set<() => void>()

// Safari can't tell whether the site sits on the home screen: the installed
// app keeps its own storage, apart from Safari's. So on iOS we remember it here
// once the visitor tells us, or once their account is seen opening the app.
const KNOWN_INSTALLED_KEY = 'taama-app-installed'

const readKnownInstalled = () => {
  try {
    return window.localStorage.getItem(KNOWN_INSTALLED_KEY) === '1'
  } catch {
    return false
  }
}

// Nothing is installable while rendering on the server.
const SERVER_STATE: InstallState = {
  hasNativePrompt: false,
  installed: false,
  isIOS: false,
  isStandalone: true,
  knownInstalled: false,
}

let state: InstallState = SERVER_STATE

const refresh = () => {
  state = {
    hasNativePrompt: deferredPrompt !== null,
    installed: appInstalled,
    isIOS: detectIOS(),
    isStandalone: detectStandalone(),
    knownInstalled: readKnownInstalled(),
  }
  listeners.forEach((listener) => listener())
}

/** Stops offering the app on this browser for good. */
export function markAppInstalled() {
  try {
    window.localStorage.setItem(KNOWN_INSTALLED_KEY, '1')
  } catch {
    /* private mode — the offer will come back on the next visit */
  }
  refresh()
}

if (typeof window !== 'undefined') {
  refresh()

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e as BeforeInstallPromptEvent
    refresh()
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    appInstalled = true
    refresh()
  })

  window.matchMedia('(display-mode: standalone)').addEventListener('change', refresh)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useInstallApp() {
  const { hasNativePrompt, installed, isIOS, isStandalone, knownInstalled } = useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE
  )
  const [installing, setInstalling] = useState(false)

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    if (!deferredPrompt) return isIOS ? 'ios' : 'unavailable'

    setInstalling(true)
    try {
      const event = deferredPrompt
      await event.prompt()
      const { outcome } = await event.userChoice
      // The event is single-use — drop it whatever the user chose.
      deferredPrompt = null
      if (outcome === 'accepted') appInstalled = true
      refresh()
      return outcome
    } catch (e) {
      console.error('Install prompt failed:', e)
      return 'unavailable'
    } finally {
      setInstalling(false)
    }
  }, [isIOS])

  // Chrome and Edge only fire the native prompt while the app is *not*
  // installed on this device, so that signal is trusted as is. iOS has no
  // programmatic prompt (we offer manual steps) and no way to tell, so there
  // we rely on what we were told.
  const canInstall =
    !isStandalone && !installed && (hasNativePrompt || (isIOS && !knownInstalled))

  return { canInstall, hasNativePrompt, isIOS, isStandalone, installed, installing, promptInstall }
}
