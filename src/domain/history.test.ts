import { describe, expect, it } from 'vitest'
import { addDays } from './dates'
import { stackBlock } from './editor'
import { evaluateAll, solidifyOnCompletion } from './engine'
import { blocksOnDay } from './history'
import { createEmptyState } from './state'
import type { DomainState, Habit, ISODate } from './types'

const D0 = '2026-03-02'
const day = (n: number) => addDays(D0, n)
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => day(from + i))
const at = (date: ISODate) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d, 12).toISOString()
}

/** Ein Turm, gebaut an Tag 0 und ausgewertet bis Tag −1: Anker `a` und feste Blöcke (seit Tag −1 fest). */
function world(solids: string[]): DomainState {
  const block = (id: string, h: Partial<Habit>): Habit => ({
    id,
    towerId: 't',
    title: id,
    role: 'stacked',
    action: { kind: 'check' },
    color: 'sky',
    lifecycle: 'solid',
    formation: null,
    createdAt: at(day(-40)),
    ...h,
  })
  const habits: Habit[] = [
    block('a', { role: 'anchor', createdAt: at(day(0)) }),
    ...solids.map((id) =>
      block(id, { wasSolid: true, formation: { startedOn: day(-40), doneDays: 28, missedInRow: 0, solidifiedOn: day(-1), evaluatedThrough: day(-1) } }),
    ),
  ]
  return {
    ...createEmptyState(),
    towers: {
      t: { id: 't', name: 'Turm', timeOfDay: 'anytime', blockIds: habits.map((h) => h.id), lostBlockIds: [], createdAt: at(day(0)) },
    },
    towerOrder: ['t'],
    habits: Object.fromEntries(habits.map((h) => [h.id, h])),
    lastEvaluatedOn: day(-1),
  }
}

function withAll(s: DomainState, ids: string[], dates: ISODate[]): DomainState {
  const logs = { ...s.logs }
  for (const habitId of ids) {
    for (const date of dates) logs[`${habitId}|${date}`] = { id: `${habitId}-${date}`, habitId, towerId: 't', date, completedAt: at(date), source: 'focus' }
  }
  return { ...s, logs }
}

/** Wie in der App: Engine bis gestern, dann macht der 28. Haken von heute einen Geist sofort fest. */
function settle(s: DomainState, today: ISODate): DomainState {
  const r = evaluateAll(s, today, Date.parse(at(today)))
  return Object.keys(r.habits).reduce((acc, id) => solidifyOnCompletion(acc, id, today, Date.parse(at(today))), r)
}

const T12 = day(12)

describe('Verlauf – welche Blöcke an einem Tag zählen', () => {
  it('nur Blöcke, die an dem Tag schon auf dem Turm standen', () => {
    const s = settle(withAll(world(['b']), ['a', 'b'], range(0, 11)), T12)
    const later = stackBlock(s, 't', { title: 'n', color: 'rose', action: { kind: 'check' } }, T12, Date.parse(at(T12)), 'n')
    expect(blocksOnDay(later, 't')(day(11)).map((h) => h.id)).toEqual(['a', 'b'])
    expect(blocksOnDay(later, 't')(T12).map((h) => h.id)).toEqual(['a', 'b', 'n'])
  })

  it('nichts vor dem Turmbau', () => {
    const s = settle(withAll(world(['b']), ['a', 'b'], range(0, 11)), T12)
    expect(blocksOnDay(s, 't')(day(-1))).toEqual([])
  })

  it('verlorene Blöcke zählen bis einschließlich ihres Verlusttags', () => {
    // b nie erledigt → fällt an Tag 3.
    const fell = settle(withAll(world(['b', 'c']), ['a', 'c'], range(0, 11)), T12)
    const on = blocksOnDay(fell, 't')
    expect(fell.habits.b!.lifecycle).toBe('fallen')
    expect(on(day(3)).map((h) => h.id)).toEqual(['a', 'c', 'b'])
    expect(on(day(4)).map((h) => h.id)).toEqual(['a', 'c'])
  })
})
