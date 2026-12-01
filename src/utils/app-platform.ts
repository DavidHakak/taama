// Browser-only checks about the device and how the site was opened. Kept free
// of side effects so any page can import them without touching install events.

export type AppPlatform = 'ios' | 'android' | 'desktop'

export const detectIOS = () => {
  const ua = window.navigator.userAgent.toLowerCase()
  // iPadOS 13+ reports itself as a Mac, so we also look for a touch screen.
  const iPadOS = /macintosh/.test(ua) && navigator.maxTouchPoints > 1
  return /iphone|ipad|ipod/.test(ua) || iPadOS
}

/** True inside the installed app, false in an ordinary browser tab. */
export const detectStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (window.navigator as unknown as { standalone?: boolean }).standalone === true

export const detectPlatform = (): AppPlatform => {
  if (detectIOS()) return 'ios'
  if (/android/i.test(window.navigator.userAgent)) return 'android'
  return 'desktop'
}
