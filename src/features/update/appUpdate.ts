import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

/**
 * App-Updates über den Service Worker (vite-plugin-pwa, `registerType: 'prompt'`).
 *
 * Eine installierte PWA wird oft nur aus dem Hintergrund geholt statt neu geöffnet. Dabei fragt der Browser nicht
 * nach einem neuen Service Worker, und ein gefundener wartet, bis alle Fenster zu sind. Darum hier:
 *   - beim Zurückkehren in die App und jede halbe Stunde selbst nachfragen,
 *   - eine gefundene Version melden (Einstellungen, Punkt am Zahnrad),
 *   - mit einem Tipp aktivieren und die Seite neu laden.
 */

export type UpdateStatus =
  /** Noch nicht geprüft oder kein Service Worker (Entwicklung, alter Browser). */
  | 'idle'
  | 'checking'
  /** Gerade geprüft: nichts Neues. */
  | 'current'
  /** Neue Version liegt bereit und wartet auf „Laden“. */
  | 'available'
  /** Neue Version wird aktiviert, gleich folgt der Neustart. */
  | 'updating'
  /** Prüfen fehlgeschlagen, meist offline. */
  | 'error'

/** Automatisch höchstens so oft nachfragen; der Knopf in den Einstellungen fragt immer. */
const AUTO_CHECK_MIN_GAP_MS = 60_000
const AUTO_CHECK_INTERVAL_MS = 30 * 60_000
/** Kommt nach „Laden“ kein Wechsel, trotzdem neu laden: die wartende Version übernimmt dann spätestens beim Start. */
const RELOAD_FALLBACK_MS = 4000

let status: UpdateStatus = 'idle'
let registration: ServiceWorkerRegistration | undefined
let activate: (() => Promise<void>) | undefined
let lastCheck = 0
const listeners = new Set<() => void>()

function setStatus(next: UpdateStatus) {
  if (status === next) return
  // Eine gefundene Version bleibt gemeldet, auch wenn danach noch einmal geprüft wird.
  if (status === 'available' && (next === 'checking' || next === 'current' || next === 'error')) return
  status = next
  listeners.forEach((l) => l())
}

/** Einmal beim Start (main.tsx): Service Worker registrieren und regelmäßig nach Updates fragen. */
export function startAppUpdates() {
  if (!('serviceWorker' in navigator)) return
  activate = registerSW({
    immediate: true,
    onNeedRefresh: () => setStatus('available'),
    onRegisteredSW: (_url, reg) => {
      registration = reg
      if (reg?.waiting) setStatus('available')
    },
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate({ auto: true })
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void checkForUpdate({ auto: true })
  }, AUTO_CHECK_INTERVAL_MS)
}

/** Fragt den Server nach einer neuen Version. Ein Fund meldet sich über `onNeedRefresh`. */
export async function checkForUpdate({ auto = false } = {}): Promise<void> {
  const reg = registration
  if (!reg || status === 'updating') return
  const now = Date.now()
  if (auto && now - lastCheck < AUTO_CHECK_MIN_GAP_MS) return
  lastCheck = now

  if (!auto) setStatus('checking')
  try {
    await reg.update()
  } catch {
    if (!auto) setStatus('error')
    return
  }
  if (reg.waiting) return setStatus('available')
  const installing = reg.installing
  if (!installing) return auto ? undefined : setStatus('current')
  // Neue Version lädt noch ihre Dateien; fertig installiert meldet sie sich als „available“.
  if (!auto)
    installing.addEventListener('statechange', () => {
      if (installing.state === 'redundant') setStatus('error')
    })
}

/** Wartende Version aktivieren und die App damit neu starten. */
export function applyUpdate() {
  if (status !== 'available' || !activate) return
  setStatus('updating')
  // Normalerweise lädt registerSW neu, sobald die neue Version die Seite übernimmt. Steuert der Service Worker die
  // Seite noch nicht (erster Besuch), gibt es diesen Wechsel nie: dann reicht „aktiviert“.
  const waiting = registration?.waiting
  waiting?.addEventListener('statechange', () => {
    if (waiting.state === 'activated') window.location.reload()
  })
  void activate()
  window.setTimeout(() => window.location.reload(), RELOAD_FALLBACK_MS)
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useUpdateStatus(): UpdateStatus {
  return useSyncExternalStore(subscribe, () => status)
}
