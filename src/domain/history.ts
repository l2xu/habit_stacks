import { dateOf } from './dates'
import { isDue } from './rhythm'
import type { DomainState, Habit, ID, ISODate, TowerEvent } from './types'

/** Ab diesem Tag zählt ein Block: Stapeltag (auch nach dem Neu-Stapeln), beim Anker der Bautag. */
export const blockStart = (h: Pick<Habit, 'formation' | 'createdAt'>, dayStartsAtHour: number): ISODate =>
  h.formation?.startedOn ?? dateOf(h.createdAt, dayStartsAtHour)

/**
 * Blöcke, die an einem Tag auf dem Turm standen und fällig waren, von unten nach oben – für den Streak-Verlauf:
 * was heute steht und da schon gestapelt war, danach gebrochene und abgefallene Blöcke bis einschließlich ihres
 * Verlusttags. Abgebaute Blöcke zählen nicht, Blöcke mit Ruhetag (Rhythmus) auch nicht.
 */
export function blocksOnDay(s: Pick<DomainState, 'towers' | 'habits' | 'events' | 'settings'>, towerId: ID): (date: ISODate) => Habit[] {
  const tower = s.towers[towerId]
  if (!tower) return () => []
  const hour = s.settings.dayStartsAtHour
  const created = dateOf(tower.createdAt, hour)
  const losses = lossDays(s.events, towerId)
  const standing = tower.blockIds.flatMap((id) => s.habits[id] ?? [])
  const lost = tower.lostBlockIds.flatMap((id) => {
    const h = s.habits[id]
    const lostOn = h && lossDay(h, losses)
    return h && lostOn ? [{ h, lostOn }] : []
  })
  return (date) =>
    date < created
      ? []
      : [
          ...standing.filter((h) => blockStart(h, hour) <= date && isDue(h, date)),
          ...lost.filter(({ h, lostOn }) => blockStart(h, hour) <= date && date <= lostOn && isDue(h, date)).map(({ h }) => h),
        ]
}

/** Tag des letzten Verlusts je Block (weggebrochen, abgefallen oder beim Einsturz). */
function lossDays(events: TowerEvent[], towerId: ID): Map<ID, ISODate> {
  const days = new Map<ID, ISODate>()
  for (const e of events) {
    if (e.towerId !== towerId) continue
    if (e.type === 'block_broken' || e.type === 'block_fallen') days.set(e.habitId, e.date)
    if (e.type === 'tower_collapsed') for (const id of e.habitIds) days.set(id, e.date)
  }
  return days
}

/** Tag, an dem ein gebrochener oder abgefallener Block den Turm verlassen hat (null: steht noch oder unbekannt). */
function lossDay(h: Habit, losses: Map<ID, ISODate>): ISODate | null {
  if (h.lifecycle === 'broken') return h.formation?.brokenOn ?? losses.get(h.id) ?? null
  if (h.lifecycle === 'fallen') return losses.get(h.id) ?? null
  return null
}
