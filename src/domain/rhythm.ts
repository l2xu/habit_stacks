import { addDays, diffDays } from './dates'
import type { Habit, ISODate, Rhythm, RhythmPeriod, SkipRules, Weekday } from './types'

/**
 * Rhythmus eines Blocks – Überblick: README.md, Abschnitt „Spielregeln in Kürze“.
 *
 * Termine sind die Tage, an denen ein Block fällig ist. Dazwischen hat er Ruhetag: Er zählt nicht, lässt sich nicht
 * abhaken und verpasst nichts. Damit ein seltener Block nicht ewig braucht, wird hochgerechnet: Jeder Termin steht
 * für die Tage bis zum nächsten Termin (täglich 1, Mo + Do abwechselnd 3 und 4, wöchentlich 7). Ein erledigter
 * Termin bringt so viele Würfel, ein verpasster zählt so viele Tage fürs Bröckeln. Täglich ändert sich dadurch nichts.
 */

export const DAILY: Rhythm = { kind: 'daily' }
/** Spanne für „alle x Tage“: Bei höchstens 7 braucht jeder Block mindestens 4 Häkchen, bis er fest ist. */
export const INTERVAL_MIN = 2
export const INTERVAL_MAX = 7

/** So weit sucht `nextDue`/`prevDue` – der längste Abstand zwischen zwei Terminen ist eine Woche. */
const SEARCH_DAYS = 14

/** Wochentag eines Kalendertags, 0 = Montag. */
export function weekdayOf(d: ISODate): Weekday {
  // Der 1. Januar 2024 war ein Montag.
  return (((diffDays(d, '2024-01-01') % 7) + 7) % 7) as Weekday
}

/** Bereinigt einen Rhythmus: Wochentage sortiert und einmalig, alle sieben oder „alle 1 Tage“ = täglich. null: ungültig. */
export function cleanRhythm(r: Rhythm): Rhythm | null {
  if (r.kind === 'daily') return DAILY
  if (r.kind === 'interval') {
    if (!Number.isInteger(r.every) || r.every < 1 || r.every > INTERVAL_MAX) return null
    return r.every === 1 ? DAILY : { kind: 'interval', every: r.every }
  }
  const days = [...new Set(r.days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b)
  if (days.length === 0) return null
  return days.length === 7 ? DAILY : { kind: 'weekdays', days }
}

export function sameRhythm(a: Rhythm, b: Rhythm): boolean {
  if (a.kind === 'weekdays' && b.kind === 'weekdays') return a.days.length === b.days.length && a.days.every((d, i) => d === b.days[i])
  if (a.kind === 'interval' && b.kind === 'interval') return a.every === b.every
  return a.kind === b.kind
}

/** Was ein Block für den Rhythmus braucht – der Anker ist immer täglich. */
export type RhythmBlock = Pick<Habit, 'role' | 'formation' | 'rhythms'>

interface Period {
  rhythm: Exclude<Rhythm, { kind: 'daily' }>
  /** Raster-Beginn für „alle x Tage“: Rhythmus-Wechsel oder Start des aktuellen Laufs (Stapeln, Neu-Stapeln). */
  from: ISODate
}

/** Rhythmus an Tag d; null = täglich. */
function periodAt(h: RhythmBlock, d: ISODate): Period | null {
  if (h.role !== 'stacked' || !h.rhythms) return null
  const p = h.rhythms.findLast((x) => x.since <= d)
  if (!p || p.rhythm.kind === 'daily') return null
  const start = h.formation?.startedOn
  return { rhythm: p.rhythm, from: start && start > p.since ? start : p.since }
}

function hits(p: Period, d: ISODate): boolean {
  if (p.rhythm.kind === 'weekdays') return p.rhythm.days.includes(weekdayOf(d))
  const n = diffDays(d, p.from)
  return n >= 0 && n % p.rhythm.every === 0
}

export const rhythmOn = (h: RhythmBlock, d: ISODate): Rhythm => periodAt(h, d)?.rhythm ?? DAILY

/** Gilt an Tag d der tägliche Rhythmus (ohne Ruhetage)? */
export const isDaily = (h: RhythmBlock, d: ISODate): boolean => periodAt(h, d) === null

/** Ist der Block an Tag d fällig? Vor dem Start seines aktuellen Laufs nie, ohne Rhythmus sonst immer. */
export function isDue(h: RhythmBlock, d: ISODate): boolean {
  if (h.formation && d < h.formation.startedOn) return false
  const p = periodAt(h, d)
  return !p || hits(p, d)
}

/**
 * Tage vom Termin d bis zum nächsten Termin, im Rhythmus, der an d gilt: täglich 1, Mo + Do 3 bzw. 4, wöchentlich 7.
 * So viele Würfel bringt das Häkchen an d, so viele Tage zählt es fürs Bröckeln, wenn es fehlt.
 */
export function gapAfter(h: RhythmBlock, d: ISODate): number {
  const p = periodAt(h, d)
  if (!p) return 1
  if (p.rhythm.kind === 'interval') return p.rhythm.every
  for (let k = 1; k < 7; k++) if (hits(p, addDays(d, k))) return k
  return 7
}

/** Nächster Termin ab d (einschließlich); null, wenn keiner in Sicht ist. */
export function nextDue(h: RhythmBlock, d: ISODate): ISODate | null {
  for (let k = 0; k <= SEARCH_DAYS; k++) {
    const x = addDays(d, k)
    if (isDue(h, x)) return x
  }
  return null
}

/** Letzter Termin vor d im aktuellen Lauf; null, wenn es keinen gibt. */
export function prevDue(h: RhythmBlock, d: ISODate): ISODate | null {
  for (let k = 1; k <= SEARCH_DAYS; k++) {
    const x = addDays(d, -k)
    if (h.formation && x < h.formation.startedOn) return null
    if (isDue(h, x)) return x
  }
  return null
}

/** Beginnt an Tag d ein neuer Rhythmus? Dann zählen Wackeln und Bröckeln ab d neu, die Würfel bleiben. */
export const rhythmStartsOn = (h: Pick<Habit, 'rhythms'>, d: ISODate): boolean => h.rhythms?.some((p) => p.since === d) ?? false

/**
 * Neuer Rhythmus ab Tag d. Spätere und gleichzeitige Einträge entfallen (mehrmals am selben Tag ändern: der letzte
 * zählt). Gilt an d ohnehin schon derselbe Rhythmus, entsteht kein Eintrag – und damit kein Neubeginn der Zähler.
 */
export function rhythmsFrom(h: RhythmBlock, rhythm: Rhythm, d: ISODate): RhythmPeriod[] | undefined {
  const kept = (h.rhythms ?? []).filter((p) => p.since < d)
  const next = sameRhythm(rhythmOn({ ...h, rhythms: kept }, d), rhythm) ? kept : [...kept, { since: d, rhythm }]
  return next.length > 0 ? next : undefined
}

/** Häkchen, die ab Tag `from` (einschließlich) noch nötig sind, um von `stones` auf `target` Würfel zu kommen. */
export function checksToSolid(h: RhythmBlock, from: ISODate, stones: number, target: number): number {
  let checks = 0
  for (let d = from, k = 0; stones < target && k < 400; d = addDays(d, 1), k++) {
    if (!isDue(h, d)) continue
    stones += gapAfter(h, d)
    checks++
  }
  return checks
}

/** Ein noch nicht gestapelter Block mit diesem Rhythmus ab `start` – für Vorschau und Texte im Editor. */
export const plannedBlock = (rhythm: Rhythm, start: ISODate): RhythmBlock => ({
  role: 'stacked',
  formation: { startedOn: start, doneDays: 0, missedInRow: 0, evaluatedThrough: null },
  rhythms: rhythm.kind === 'daily' ? undefined : [{ since: start, rhythm }],
})

// ───────────────────────────── Bröckeln ─────────────────────────────

/** Tage, die die verpassten Termine eines festen Blocks abdecken (ohne `skippedDays`: wie täglich). */
export const missedDays = (h: Pick<Habit, 'skippedInRow' | 'skippedDays'>): number => h.skippedDays ?? h.skippedInRow ?? 0

/** Bröckelt ein fester Block, dessen verpasste Termine `days` Tage abdecken? */
export const crumblesWith = (skip: SkipRules, days: number): boolean => days >= skip.crumbleAfter

/**
 * Fällt ein fester Block mit `missed` verpassten Terminen in Folge, die `days` Tage abdecken? Täglich nach
 * `fallAfter` Tagen; mit Rhythmus frühestens beim zweiten verpassten Termin – ein einzelner verpasster
 * Wochen-Termin lässt ihn nur bröckeln.
 */
export const fallsWith = (skip: SkipRules, missed: number, days: number): boolean =>
  days >= skip.fallAfter && missed >= Math.min(2, skip.fallAfter)

/**
 * Wann ein fester Block ohne Häkchen abfällt: in so vielen Tagen ab `today` (1 = morgen früh, wenn er heute fehlt).
 * `missed`/`days`: Stand zu Beginn von `today`.
 */
export function fallInDays(h: RhythmBlock, skip: SkipRules, today: ISODate, missed: number, days: number): number {
  for (let k = 0; k < 4 * SEARCH_DAYS; k++) {
    const d = addDays(today, k)
    if (!isDue(h, d)) continue
    missed++
    days += gapAfter(h, d)
    if (fallsWith(skip, missed, days)) return k + 1
  }
  return skip.fallAfter
}
