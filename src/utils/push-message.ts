// Limits and checks for a push message written by staff. Shared by the
// broadcast page and the per-customer message, on the client and the server.

// Android caps the visible title/body; keeping them within range means the
// notification is not silently truncated mid-word.
export const PUSH_TITLE_MAX = 80
export const PUSH_BODY_MAX = 300
export const PUSH_CTA_MAX = 24

export const PUSH_DESTINATIONS = [
  { value: '/', label: 'דף הבית של החנות' },
  { value: '/my-account', label: 'האזור האישי' },
  { value: 'custom', label: 'כתובת אחרת (נתיב פנימי)' },
]

export interface PushMessageInput {
  title: string
  body: string
  ctaLabel: string
  /** In-app destination, e.g. "/", "/my-account". */
  url: string
}

/** Only same-origin, relative paths: `//host` or `https://` would send the reader off the site. */
export function isInternalPath(url: string) {
  return url.startsWith('/') && !url.startsWith('//')
}

export type ValidatedPushMessage =
  | { ok: true; message: PushMessageInput }
  | { ok: false; error: string }

/** Trims, fills defaults and rejects anything the notification can't carry. */
export function validatePushMessage(input: PushMessageInput): ValidatedPushMessage {
  const title = input.title?.trim()
  const body = input.body?.trim()
  const ctaLabel = input.ctaLabel?.trim() || 'פתיחה'
  const url = input.url?.trim() || '/'

  if (!title) return { ok: false, error: 'יש להזין כותרת' }
  if (!body) return { ok: false, error: 'יש להזין תוכן להודעה' }
  if (!isInternalPath(url)) {
    return { ok: false, error: 'כתובת היעד חייבת להיות נתיב פנימי (מתחיל ב-/)' }
  }
  if (title.length > PUSH_TITLE_MAX) return { ok: false, error: `הכותרת ארוכה מדי (עד ${PUSH_TITLE_MAX} תווים)` }
  if (body.length > PUSH_BODY_MAX) return { ok: false, error: `התוכן ארוך מדי (עד ${PUSH_BODY_MAX} תווים)` }
  if (ctaLabel.length > PUSH_CTA_MAX) return { ok: false, error: `טקסט הכפתור ארוך מדי (עד ${PUSH_CTA_MAX} תווים)` }

  return { ok: true, message: { title, body, ctaLabel, url } }
}
