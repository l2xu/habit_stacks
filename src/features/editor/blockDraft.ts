import { addDays } from '@/domain/dates'
import type { BlockInput } from '@/domain/editor'
import { rhythmOn, weekdayOf } from '@/domain/rhythm'
import type { BlockColor, Habit, HabitAction, ID, ISODate, Rhythm, Weekday } from '@/domain/types'
import { BLOCK_PALETTE } from '@/features/world/palette'

/** Ansichten im Editor-Sheet. `first`: direkt nach dem Bau eines Turms ("Später" schließt). */
export type EditorRoute =
  | { kind: 'new-tower' }
  | { kind: 'tower'; towerId: ID }
  | { kind: 'new-block'; towerId: ID; first?: boolean }
  | { kind: 'edit-block'; towerId: ID; habitId: ID }
  | { kind: 'rubble'; towerId: ID }

/** Formularzustand eines Blocks (Anker, neuer oder bestehender Block). */
export interface BlockDraft {
  title: string
  color: BlockColor
  kind: HabitAction['kind']
  minutes: number
  /** Rhythmus – nur gestapelte Blöcke, der Anker bleibt täglich. Tage und Abstand bleiben beim Umschalten erhalten. */
  rhythm: Rhythm['kind']
  days: Weekday[]
  every: number
}

export const TITLE_MAX = 40
/** Turmnamen stehen über dem Turm; länger würde in den Nachbarn ragen. */
export const TOWER_NAME_MAX = 24
/** Timer-Dauern für den Stepper in Minuten. */
export const TIMER_MINUTES = [1, 2, 3, 5, 10, 15, 20, 25, 30, 45, 60, 90, 120] as const

export const BLOCK_COLORS = Object.keys(BLOCK_PALETTE) as BlockColor[]

export const COLOR_NAMES: Record<BlockColor, string> = {
  slate: 'Schiefer',
  sky: 'Himmel',
  mustard: 'Senf',
  terracotta: 'Terrakotta',
  cream: 'Creme',
  sage: 'Salbei',
  lavender: 'Lavendel',
  rose: 'Rosé',
  teal: 'Petrol',
}

export const WEEKDAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const
const WEEKDAY_EVERY = ['Montags', 'Dienstags', 'Mittwochs', 'Donnerstags', 'Freitags', 'Samstags', 'Sonntags'] as const

/** „Täglich“, „Montags“, „Mo, Do“, „Mo–Fr“, „Alle 3 Tage“ */
export function rhythmLabel(r: Rhythm): string {
  if (r.kind === 'daily') return 'Täglich'
  if (r.kind === 'interval') return `Alle ${r.every} Tage`
  if (r.days.length === 1) return WEEKDAY_EVERY[r.days[0]!]
  const parts: string[] = []
  for (let i = 0; i < r.days.length; ) {
    let j = i
    while (j + 1 < r.days.length && r.days[j + 1] === r.days[j]! + 1) j++
    // Ab drei Tagen am Stück als Spanne: Mo–Fr
    if (j - i >= 2) parts.push(`${WEEKDAY_SHORT[r.days[i]!]}–${WEEKDAY_SHORT[r.days[j]!]}`)
    else for (let k = i; k <= j; k++) parts.push(WEEKDAY_SHORT[r.days[k]!])
    i = j + 1
  }
  return parts.join(', ')
}

/** Kurz für Listen: „heute“, „morgen“, sonst der Wochentag („Do“). */
export const dueShort = (date: ISODate, today: ISODate) =>
  date <= today ? 'heute' : date === addDays(today, 1) ? 'morgen' : WEEKDAY_SHORT[weekdayOf(date)]

/** Titel ohne weiche Trennstellen – für Fließtext. */
export const plainTitle = (t: string) => t.replaceAll('\u00AD', '')

export const actionLabel = (a: HabitAction) => (a.kind === 'timer' ? `Timer ${Math.round(a.durationSec / 60)} Min.` : 'Abhaken')

/** Erste Farbe, die noch nicht vorkommt – so bleibt der Stapel bunt. */
export function nextColor(used: readonly BlockColor[]): BlockColor {
  return BLOCK_COLORS.find((c) => !used.includes(c)) ?? BLOCK_COLORS[used.length % BLOCK_COLORS.length]!
}

export const emptyDraft = (color: BlockColor): BlockDraft => ({ title: '', color, kind: 'check', minutes: 5, rhythm: 'daily', days: [], every: 2 })

export function draftFrom(h: Pick<Habit, 'title' | 'color' | 'action' | 'role' | 'formation' | 'rhythms'>, today: ISODate): BlockDraft {
  const r = rhythmOn(h, today)
  return {
    title: h.title,
    color: h.color,
    kind: h.action.kind,
    minutes: h.action.kind === 'timer' ? Math.max(1, Math.round(h.action.durationSec / 60)) : 5,
    rhythm: r.kind,
    days: r.kind === 'weekdays' ? r.days : [],
    every: r.kind === 'interval' ? r.every : 2,
  }
}

export function draftRhythm(d: BlockDraft): Rhythm {
  if (d.rhythm === 'weekdays') return { kind: 'weekdays', days: d.days.toSorted((a, b) => a - b) }
  if (d.rhythm === 'interval') return { kind: 'interval', every: d.every }
  return { kind: 'daily' }
}

export function draftToInput(d: BlockDraft): BlockInput {
  return {
    title: d.title,
    color: d.color,
    action: d.kind === 'timer' ? { kind: 'timer', durationSec: d.minutes * 60 } : { kind: 'check' },
    rhythm: draftRhythm(d),
  }
}

/** Ohne Titel oder bei „Wochentage“ ohne einen einzigen Tag lässt sich nichts speichern. */
export const draftValid = (d: BlockDraft) => d.title.trim().length > 0 && (d.rhythm !== 'weekdays' || d.days.length > 0)

/** Nächste Stufe aus TIMER_MINUTES; krumme Werte rasten auf die Liste ein. */
export function stepMinutes(current: number, dir: -1 | 1): number {
  return (dir > 0 ? TIMER_MINUTES.find((m) => m > current) : TIMER_MINUTES.findLast((m) => m < current)) ?? current
}
