import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { addDays, dateOf } from '@/domain/dates'
import { restackHeadStart } from '@/domain/editor'
import { isPausedOn } from '@/domain/engine'
import { blocksOnDay } from '@/domain/history'
import { crumblesWith, fallInDays, fallsWith, gapAfter, isDaily, isDue, missedDays, nextDue, prevDue, rhythmStartsOn } from '@/domain/rhythm'
import type { BlockVM, DayMark, DomainState, Habit, ID, ISODate, LostBlockVM, Tower, TowerVM } from '@/domain/types'
import { useAppStore } from './useAppStore'

type WorldSlice = Pick<DomainState, 'towers' | 'towerOrder' | 'habits' | 'logs' | 'events' | 'rules' | 'settings'>

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * Baut das View-Modell eines Turms. Liest nur den gespeicherten Zustand
 * (lifecycle, formation, skippedInRow, Pausen) – berechnet ihn nicht. Das macht die Engine.
 */
export function buildTowerVM(s: WorldSlice, tower: Tower, today: ISODate): TowerVM {
  const habits = tower.blockIds.flatMap((id) => s.habits[id] ?? [])
  const isDone = (habitId: string, date: ISODate) => `${habitId}|${date}` in s.logs
  const towerEvents = s.events.filter((e) => e.towerId === tower.id)
  const streak = currentStreak(activeDays(s, tower.id), (d) => isPausedOn(tower, d), today)

  const { formationDays, skip } = s.rules
  const blocks = habits.map((h, level): BlockVM => {
    const base = { id: h.id, title: h.title, color: h.color, level, doneToday: isDone(h.id, today) }
    if (h.role === 'anchor') return { ...base, visual: 'anchor' }
    const due = isDue(h, today)
    // Neuer Rhythmus ab heute: Wackeln und Bröckeln zählen neu (die Engine setzt die Zähler morgen früh zurück).
    const restart = rhythmStartsOn(h, today)
    const rhythm = rhythmVM(h, today, due)
    if (h.lifecycle === 'forming' && h.formation) {
      const { doneDays, missedInRow } = h.formation
      const perCheck = rhythm ? { stonesPerCheck: gapAfter(h, rhythm.nextDue ?? today) } : {}
      // Startet erst morgen: heute weder fällig noch wackelnd, Würfel wie beim Stapeln.
      if (h.formation.startedOn > today) {
        return { ...base, visual: 'forming', stones: doneDays, formationTarget: formationDays, upcoming: true, ...rhythm, ...perCheck }
      }
      return {
        ...base,
        visual: 'forming',
        // Heute zählt mit, sobald der Block erledigt ist (die Engine bestätigt das morgen). Würfel: höchstens 27.
        stones: Math.min(formationDays, doneDays + (base.doneToday && due ? gapAfter(h, today) : 0)),
        formationTarget: formationDays,
        // Mit Rhythmus wackelt er auch an Ruhetagen weiter – bis zum nächsten Termin.
        wobbling: !restart && missedInRow > 0 && !(base.doneToday && due),
        ...rhythm,
        ...perCheck,
      }
    }
    const cleared = (base.doneToday && due) || restart
    const skips = cleared ? 0 : (h.skippedInRow ?? 0)
    const days = cleared ? 0 : missedDays(h)
    if (crumblesWith(skip, days)) {
      const fallIn = fallInDays(h, skip, today, skips, days)
      // 0 = beginnt zu bröckeln, 1 = der nächste verpasste Termin lässt ihn abfallen.
      const span = skip.fallAfter - 1 - skip.crumbleAfter
      const last = fallsWith(skip, skips + 1, days + gapAfter(h, rhythm?.nextDue ?? today))
      const progress = last || span <= 0 ? 1 : clamp01((days - skip.crumbleAfter) / span)
      return { ...base, skips, visual: 'crumbling', crumbleProgress: progress, fallIn, ...rhythm }
    }
    return { ...base, skips, visual: 'solid', ...rhythm }
  })

  const pausedSince = tower.pausedSince ?? null
  const crumbling = pausedSince ? [] : blocks.filter((b) => b.visual === 'crumbling' && !b.doneToday)
  // Was heute verloren gehen kann: nur Blöcke, die heute fällig sind.
  const urgent = pausedSince ? [] : blocks.filter((b) => !b.rest && !b.doneToday && (b.visual === 'crumbling' || b.wobbling))
  const solids = blocks.filter((b) => b.level > 0 && (b.visual === 'solid' || b.visual === 'crumbling'))
  const nextIndex = pausedSince ? -1 : blocks.findIndex((b) => !b.doneToday && !b.upcoming && !b.rest)
  const next = blocks[nextIndex]
  const nextHabit = habits[nextIndex]

  return {
    id: tower.id,
    name: tower.name,
    blocks,
    lost: buildLost(s, tower, towerEvents),
    streak,
    nextBlock: next && nextHabit ? { ...next, action: nextHabit.action } : null,
    pausedSince,
    fallIn: crumbling.length > 0 ? Math.min(...crumbling.map((b) => b.fallIn ?? skip.fallAfter)) : null,
    collapsing: solids.length >= 2 && crumbling.length === solids.length,
    atRisk: urgent.length > 0,
    stackable: !pausedSince && blocks.filter((b) => b.visual === 'forming').length < s.rules.maxFormingPerTower,
  }
}

/** Rhythmus-Angaben eines Blocks fürs View-Modell; täglich: null (das View-Modell bleibt wie ohne Rhythmus). */
function rhythmVM(h: Habit, today: ISODate, due: boolean): Pick<BlockVM, 'rest' | 'nextDue' | 'prevDue'> | null {
  const start = h.formation?.startedOn ?? today
  if (isDaily(h, start > today ? start : today)) return null
  const next = nextDue(h, today)
  const prev = prevDue(h, today)
  return { ...(!due && { rest: true }), ...(next && { nextDue: next }), ...(prev && { prevDue: prev }) }
}

/** Aktive Tage eines Turms: mindestens ein Block erledigt – auch von Blöcken, die inzwischen im Schutthaufen liegen. */
function activeDays(s: Pick<DomainState, 'logs'>, towerId: ID): Set<ISODate> {
  const days = new Set<ISODate>()
  for (const l of Object.values(s.logs)) if (l.towerId === towerId) days.add(l.date)
  return days
}

/** Aktive Tage am Stück bis heute; heute zählt, sobald etwas erledigt ist. Pausierte Tage zählen nicht und unterbrechen nicht. */
function currentStreak(active: ReadonlySet<ISODate>, paused: (d: ISODate) => boolean, today: ISODate): number {
  let streak = active.has(today) && !paused(today) ? 1 : 0
  for (let d = addDays(today, -1); paused(d) || active.has(d); d = addDays(d, -1)) if (!paused(d)) streak++
  return streak
}

/** Verlauf eines Turms fürs Streak-Overlay. */
export interface TowerHistory {
  /** Bautag – davor gibt es nichts zu zeigen. */
  created: ISODate
  markOn: (date: ISODate) => DayMark
  /** Blöcke, die an dem Tag auf dem Turm standen, von unten nach oben (`blocksOnDay`). */
  blocksOn: (date: ISODate) => Habit[]
  isDone: (habitId: ID, date: ISODate) => boolean
  /** Längster Streak seit dem Bau. */
  best: number
  /** Tage mit mindestens einem Häkchen. */
  activeTotal: number
}

export function buildTowerHistory(s: WorldSlice, tower: Tower, today: ISODate): TowerHistory {
  const created = dateOf(tower.createdAt, s.settings.dayStartsAtHour)
  const active = activeDays(s, tower.id)
  const paused = (d: ISODate) => isPausedOn(tower, d)
  const blocksOn = blocksOnDay(s, tower.id)
  const isDone = (habitId: ID, date: ISODate) => `${habitId}|${date}` in s.logs

  let run = 0
  let best = 0
  let activeTotal = 0
  for (let d = created; d <= today; d = addDays(d, 1)) {
    if (paused(d)) continue
    if (active.has(d)) {
      run++
      activeTotal++
      best = Math.max(best, run)
    } else if (d < today) run = 0
  }

  const markOn = (date: ISODate): DayMark => {
    if (date < created || date > today) return 'none'
    if (paused(date)) return 'paused'
    const blocks = blocksOn(date)
    if (blocks.length > 0 && blocks.every((h) => isDone(h.id, date))) return 'done'
    if (date === today) return 'pending'
    // Teilweise = aktiver Tag, zählt also für den Streak – auch wenn nur ein inzwischen abgebauter Block erledigt war.
    return active.has(date) ? 'partial' : 'missed'
  }

  return { created, markOn, blocksOn, isDone, best, activeTotal }
}

const LOSS_EVENTS = new Set(['block_broken', 'block_fallen', 'block_removed'])

/** Schutthaufen, neuester Verlust zuerst; Datum und Verfestigungstag aus dem letzten Verlust-Ereignis. */
function buildLost(s: WorldSlice, tower: Tower, towerEvents: DomainState['events']): LostBlockVM[] {
  const lastLoss = new Map<ID, DomainState['events'][number]>()
  for (const e of towerEvents) {
    if (LOSS_EVENTS.has(e.type) && 'habitId' in e) lastLoss.set(e.habitId, e)
    if (e.type === 'tower_collapsed') for (const id of e.habitIds) lastLoss.set(id, e)
  }

  return tower.lostBlockIds.toReversed().flatMap((id): LostBlockVM[] => {
    const h = s.habits[id]
    if (!h || (h.lifecycle !== 'broken' && h.lifecycle !== 'fallen' && h.lifecycle !== 'removed')) return []
    const e = lastLoss.get(id)
    return [
      {
        id,
        title: h.title,
        color: h.color,
        reason: e?.type === 'tower_collapsed' ? 'collapsed' : h.lifecycle,
        lostOn: e?.date ?? (h.endedAt ? dateOf(h.endedAt, s.settings.dayStartsAtHour) : null),
        onDay: e?.type === 'block_broken' ? e.onDay : undefined,
        headStart: restackHeadStart(s, h),
      },
    ]
  })
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Teilt unveränderte Teile mit dem vorigen View-Modell desselben Turms: Ist `next` inhaltlich gleich, kommt `prev`
 * zurück, sonst `next` mit allen unveränderten Blöcken aus `prev`. So behalten unveränderte Blöcke ihre Lage samt
 * Geometrie (`layoutTower`), und die Caches der Canvas-Welt greifen weiter – ein Häkchen ändert nur den einen Block.
 */
export function reuseUnchanged(prev: TowerVM | undefined, next: TowerVM): TowerVM {
  if (!prev) return next
  if (same(prev, next)) return prev
  const old = new Map(prev.blocks.map((b) => [b.id, b]))
  return {
    ...next,
    blocks: next.blocks.map((b) => {
      const o = old.get(b.id)
      return o && same(o, b) ? o : b
    }),
  }
}

/** Zuletzt ausgegebenes View-Modell je Turm – geteilt von Startseite, Fokus-Modus und Editor. */
const lastVMs = new Map<ID, TowerVM>()

function sharedTowerVM(s: WorldSlice, tower: Tower, today: ISODate): TowerVM {
  const vm = reuseUnchanged(lastVMs.get(tower.id), buildTowerVM(s, tower, today))
  lastVMs.set(tower.id, vm)
  return vm
}

const useWorldSlice = (): WorldSlice =>
  useAppStore(
    useShallow((s) => ({
      towers: s.towers,
      towerOrder: s.towerOrder,
      habits: s.habits,
      logs: s.logs,
      events: s.events,
      rules: s.rules,
      settings: s.settings,
    })),
  )

/** View-Modelle der Türme auf der Insel. */
export function useTowerVMs(today: ISODate): TowerVM[] {
  const slice = useWorldSlice()
  return useMemo(
    () =>
      slice.towerOrder.flatMap((id) => {
        const tower = slice.towers[id]
        return tower ? [sharedTowerVM(slice, tower, today)] : []
      }),
    [slice, today],
  )
}

/** Verlauf eines Turms fürs Streak-Overlay (null, sobald er gelöscht ist). */
export function useTowerHistory(towerId: ID, today: ISODate): TowerHistory | null {
  const slice = useWorldSlice()
  return useMemo(() => {
    const tower = slice.towers[towerId]
    return tower ? buildTowerHistory(slice, tower, today) : null
  }, [slice, towerId, today])
}

/** Ein einzelner Turm (null, sobald er gelöscht ist). */
export function useTowerVM(towerId: ID, today: ISODate): TowerVM | null {
  const slice = useWorldSlice()
  return useMemo(() => {
    const tower = slice.towers[towerId]
    return tower ? sharedTowerVM(slice, tower, today) : null
  }, [slice, towerId, today])
}
