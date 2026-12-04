import { describe, expect, it } from 'vitest'
import { describeEvent } from '@/features/news/news'
import { towerMessage } from '@/features/notify/plan'
import { buildTowerVM } from '@/store/selectors'
import { addDays } from './dates'
import { restackBlock, stackBlock, updateBlock } from './editor'
import { evaluateAll, solidifyOnCompletion } from './engine'
import { createFocusSession } from './focus'
import { blocksOnDay, canEditDay, setPastDone } from './retro'
import { checksToSolid, cleanRhythm, gapAfter, isDue, nextDue, plannedBlock, prevDue, weekdayOf } from './rhythm'
import { createEmptyState } from './state'
import type { DomainState, Habit, ISODate, Rhythm, TowerEvent, Weekday } from './types'

// D0 ist ein Montag.
const D0 = '2026-03-02'
const day = (n: number) => addDays(D0, n)
const at = (date: ISODate) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d, 12).toISOString()
}
const ms = (date: ISODate) => Date.parse(at(date))

const MO_DO: Rhythm = { kind: 'weekdays', days: [0, 3] }
const WEEKLY_MO: Rhythm = { kind: 'weekdays', days: [0] }
const MO_FR: Rhythm = { kind: 'weekdays', days: [0, 1, 2, 3, 4] }
const EVERY_3: Rhythm = { kind: 'interval', every: 3 }

interface BlockSpec {
  id: string
  anchor?: boolean
  rhythm?: Rhythm
  /** Geister-Block ab diesem Tag; ohne Angabe: verfestigt. */
  formingFrom?: ISODate
  doneDays?: number
}

/** Ein Turm, ausgewertet bis zum Vortag von `evaluatedFrom` (Standard: D0). Rhythmen gelten seit Tag −100. */
function world(blocks: BlockSpec[], evaluatedFrom: ISODate = D0): DomainState {
  const habits: Habit[] = blocks.map((b) => ({
    id: b.id,
    towerId: 't',
    title: b.id,
    role: b.anchor ? 'anchor' : 'stacked',
    action: { kind: 'check' },
    color: 'sky',
    lifecycle: b.formingFrom ? 'forming' : 'solid',
    formation: b.anchor
      ? null
      : {
          startedOn: b.formingFrom ?? day(-100),
          doneDays: b.doneDays ?? (b.formingFrom ? 0 : 28),
          missedInRow: 0,
          evaluatedThrough: b.formingFrom ? null : day(-1),
        },
    ...(b.rhythm && { rhythms: [{ since: b.formingFrom ?? day(-100), rhythm: b.rhythm }] }),
    createdAt: at(day(-120)),
  }))
  return {
    ...createEmptyState(),
    towers: { t: { id: 't', name: 'Turm', timeOfDay: 'anytime', blockIds: blocks.map((b) => b.id), lostBlockIds: [], createdAt: at(day(-120)) } },
    towerOrder: ['t'],
    habits: Object.fromEntries(habits.map((h) => [h.id, h])),
    lastEvaluatedOn: addDays(evaluatedFrom, -1),
  }
}

function withLogs(s: DomainState, habitId: string, dates: ISODate[]): DomainState {
  const logs = { ...s.logs }
  for (const date of dates) logs[`${habitId}|${date}`] = { id: `${habitId}-${date}`, habitId, towerId: 't', date, completedAt: at(date), source: 'focus' }
  return { ...s, logs }
}

/** Alle genannten Tage (Indizes ab D0) für den Block abgehakt. */
const done = (s: DomainState, habitId: string, days: number[]) => withLogs(s, habitId, days.map(day))
const detail = (events: TowerEvent[]) => events.map((e) => `${e.type}${'habitId' in e ? `:${e.habitId}` : ''}@${e.date}`)
const ANCHOR: BlockSpec = { id: 'a', anchor: true }

describe('Rhythmus – Termine', () => {
  it('kennt die Wochentage (0 = Montag)', () => {
    expect(weekdayOf(D0)).toBe(0)
    expect(weekdayOf(day(3))).toBe(3)
    expect(weekdayOf(day(6))).toBe(6)
    expect(weekdayOf('2026-12-04')).toBe(4)
  })

  it('bereinigt Rhythmen: alle Tage oder „alle 1 Tage“ sind täglich, leer oder zu lang ist ungültig', () => {
    expect(cleanRhythm({ kind: 'weekdays', days: [3, 0, 3] })).toEqual(MO_DO)
    expect(cleanRhythm({ kind: 'weekdays', days: [0, 1, 2, 3, 4, 5, 6] })).toEqual({ kind: 'daily' })
    expect(cleanRhythm({ kind: 'weekdays', days: [] })).toBeNull()
    expect(cleanRhythm({ kind: 'interval', every: 1 })).toEqual({ kind: 'daily' })
    expect(cleanRhythm({ kind: 'interval', every: 8 })).toBeNull()
    expect(cleanRhythm({ kind: 'interval', every: 2.5 })).toBeNull()
  })

  it('Mo + Do: fällig an beiden Tagen, ein Häkchen deckt die Tage bis zum nächsten Termin ab (3 bzw. 4)', () => {
    const h = plannedBlock(MO_DO, D0)
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((n) => isDue(h, day(n)))).toEqual([true, false, false, true, false, false, false, true])
    expect(gapAfter(h, D0)).toBe(3)
    expect(gapAfter(h, day(3))).toBe(4)
    expect(nextDue(h, day(1))).toBe(day(3))
    expect(prevDue(h, day(5))).toBe(day(3))
  })

  it('alle 3 Tage: ab dem Starttag, vorher nie fällig', () => {
    const h = plannedBlock(EVERY_3, day(1))
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((n) => isDue(h, day(n)))).toEqual([false, true, false, false, true, false, false, true])
    expect(gapAfter(h, day(1))).toBe(3)
  })

  it('rechnet hoch: wöchentlich 4×, Mo + Do 8×, alle 3 Tage 10× bis fest', () => {
    expect(checksToSolid(plannedBlock(WEEKLY_MO, D0), D0, 0, 28)).toBe(4)
    expect(checksToSolid(plannedBlock(MO_DO, D0), D0, 0, 28)).toBe(8)
    expect(checksToSolid(plannedBlock(EVERY_3, D0), D0, 0, 28)).toBe(10)
    expect(checksToSolid(plannedBlock({ kind: 'daily' }, D0), D0, 0, 28)).toBe(28)
  })
})

describe('Rhythmus – Verfestigung', () => {
  it('wöchentlich: jedes Häkchen bringt 7 Würfel, nach 4 Häkchen (4 × 7 = 28) ist der Block fest', () => {
    let s = done(world([ANCHOR, { id: 'g', rhythm: WEEKLY_MO, formingFrom: D0 }]), 'g', [0, 7, 14])
    s = evaluateAll(s, day(21))
    expect(s.habits.g!.formation!.doneDays).toBe(21)
    expect(s.habits.g!.lifecycle).toBe('forming')
    // Das 4. Häkchen macht ihn sofort fest – noch am selben Tag.
    s = solidifyOnCompletion(done(s, 'g', [21]), 'g', day(21), ms(day(21)))
    expect(s.habits.g!.lifecycle).toBe('solid')
    expect(s.habits.g!.formation).toMatchObject({ doneDays: 28, solidifiedOn: day(21) })
  })

  it('Ruhetage zählen nicht: kein Wackeln, kein Bruch, auch ohne ein einziges Häkchen dazwischen', () => {
    const s = evaluateAll(done(world([ANCHOR, { id: 'g', rhythm: WEEKLY_MO, formingFrom: D0 }]), 'g', [0]), day(7))
    expect(s.habits.g!.formation).toMatchObject({ doneDays: 7, missedInRow: 0, evaluatedThrough: day(6) })
    expect(detail(s.events)).toEqual([])
  })

  it('Mo + Do: wird nach 4 Wochen fest – 8 Häkchen mit 3 und 4 Würfeln', () => {
    let s = done(world([ANCHOR, { id: 'g', rhythm: MO_DO, formingFrom: D0 }]), 'g', [0, 3, 7, 10, 14, 17, 21, 24])
    s = evaluateAll(s, day(24))
    expect(s.habits.g!.formation!.doneDays).toBe(24)
    s = evaluateAll(s, day(25))
    expect(s.habits.g!.lifecycle).toBe('solid')
    expect(s.habits.g!.formation!.solidifiedOn).toBe(day(24))
  })

  it('verpasster Termin: Der Geist wackelt bis zum nächsten Termin, ein zweiter verpasster bricht ihn', () => {
    const base = world([ANCHOR, { id: 'g', rhythm: WEEKLY_MO, formingFrom: D0 }])
    let s = evaluateAll(done(base, 'g', [0]), day(8))
    expect(detail(s.events)).toEqual([`formation_wobbling:g@${day(7)}`])
    expect(buildTowerVM(s, s.towers.t!, day(10)).blocks[1]).toMatchObject({ wobbling: true, rest: true, nextDue: day(14), prevDue: day(7) })

    // Am nächsten Termin erledigt: wieder sicher.
    const saved = evaluateAll(done(base, 'g', [0, 14]), day(15))
    expect(saved.habits.g!.formation).toMatchObject({ doneDays: 14, missedInRow: 0 })

    // Auch der nächste Termin verpasst: weggebrochen.
    s = evaluateAll(s, day(15))
    expect(s.habits.g!.lifecycle).toBe('broken')
    expect(detail(s.events).at(-1)).toBe(`block_broken:g@${day(14)}`)
  })

  it('nur am Termin: ein Häkchen an einem Ruhetag zählt nicht', () => {
    const s = evaluateAll(done(world([ANCHOR, { id: 'g', rhythm: WEEKLY_MO, formingFrom: D0 }]), 'g', [1, 2]), day(7))
    expect(s.habits.g!.formation).toMatchObject({ doneDays: 0, missedInRow: 1 })
  })

  it('alle 3 Tage: Neu-Stapeln setzt das Raster auf den neuen Starttag', () => {
    let s = world([ANCHOR, { id: 'g', rhythm: EVERY_3, formingFrom: D0 }])
    s = { ...s, habits: { ...s.habits, g: { ...s.habits.g!, lifecycle: 'removed' } }, towers: { t: { ...s.towers.t!, blockIds: ['a'], lostBlockIds: ['g'] } } }
    s = restackBlock(s, 'g', day(4), ms(day(4)))
    expect([4, 5, 6, 7].map((n) => isDue(s.habits.g!, day(n)))).toEqual([true, false, false, true])
  })
})

describe('Rhythmus – Bröckeln in Tagen gerechnet', () => {
  /** Ereignisse und Stand eines festen Blocks nach `untilDay` Tagen, Anker immer erledigt. */
  function run(rhythm: Rhythm, doneDays: number[], untilDay: number) {
    let s = world([ANCHOR, { id: 'b', rhythm }])
    s = done(done(s, 'a', Array.from({ length: untilDay }, (_, i) => i)), 'b', doneDays)
    s = evaluateAll(s, day(untilDay))
    return { s, events: detail(s.events) }
  }

  it('wöchentlich: einmal verpasst bröckelt (bis zum nächsten Termin), zweimal verpasst fällt ab', () => {
    const once = run(WEEKLY_MO, [], 7)
    expect(once.events).toEqual([`block_crumbling:b@${D0}`])
    expect(once.s.habits.b).toMatchObject({ lifecycle: 'solid', skippedInRow: 1, skippedDays: 7 })
    const vm = buildTowerVM(once.s, once.s.towers.t!, day(3)).blocks[1]!
    expect(vm).toMatchObject({ visual: 'crumbling', rest: true, nextDue: day(7), fallIn: 5, crumbleProgress: 1 })

    expect(run(WEEKLY_MO, [], 8).events).toEqual([`block_crumbling:b@${D0}`, `block_fallen:b@${day(7)}`])
  })

  it('wöchentlich: am nächsten Termin erledigt, steht er wieder sicher', () => {
    const r = run(WEEKLY_MO, [7], 8)
    expect(r.events).toEqual([`block_crumbling:b@${D0}`, `block_recovered:b@${day(7)}`])
    expect(r.s.habits.b).toMatchObject({ lifecycle: 'solid', skippedInRow: 0 })
    expect(r.s.habits.b!.skippedDays).toBeUndefined()
  })

  it('Mo + Do: Mo verpasst bröckelt, Do auch verpasst fällt ab', () => {
    expect(run(MO_DO, [], 4).events).toEqual([`block_crumbling:b@${D0}`, `block_fallen:b@${day(3)}`])
  })

  it('alle 3 Tage: einmal verpasst bröckelt, zweimal fällt ab', () => {
    // Raster seit Tag −100: fällig an Tag −1, 2, 5, …
    expect(run(EVERY_3, [], 6).events).toEqual([`block_crumbling:b@${day(2)}`, `block_fallen:b@${day(5)}`])
  })

  it('Mo–Fr verhält sich wie täglich: bröckelt nach 2, fällt nach 4 verpassten Tagen', () => {
    expect(run(MO_FR, [], 4).events).toEqual([`block_crumbling:b@${day(1)}`, `block_fallen:b@${day(3)}`])
  })

  it('Mo–Fr über das Wochenende: Fr verpasst zählt 3 Tage (bröckelt), dazu Mo verpasst fällt ab', () => {
    expect(run(MO_FR, [0, 1, 2, 3], 8).events).toEqual([`block_crumbling:b@${day(4)}`, `block_fallen:b@${day(7)}`])
  })

  it('tägliche Blöcke bleiben bei 2 und 4 Tagen', () => {
    expect(run({ kind: 'daily' }, [], 4).events).toEqual([`block_crumbling:b@${day(1)}`, `block_fallen:b@${day(3)}`])
  })
})

describe('Rhythmus – ändern', () => {
  it('gilt ab heute: Würfel bleiben, Wackeln zählt ab heute neu', () => {
    let s = evaluateAll(done(world([ANCHOR, { id: 'g', formingFrom: D0 }]), 'g', [0, 1, 2]), day(4))
    expect(s.habits.g!.formation).toMatchObject({ doneDays: 3, missedInRow: 1 })
    expect(buildTowerVM(s, s.towers.t!, day(4)).blocks[1]!.wobbling).toBe(true)

    // Fr (Tag 4) → nur noch Mo + Do: heute Ruhetag, kein Wackeln mehr.
    s = updateBlock(s, 'g', { rhythm: MO_DO }, day(4))
    expect(s.habits.g!.rhythms).toEqual([{ since: day(4), rhythm: MO_DO }])
    expect(buildTowerVM(s, s.towers.t!, day(4)).blocks[1]).toMatchObject({ stones: 3, wobbling: false, rest: true, nextDue: day(7) })

    // Am Montag erledigt: 3 Würfel dazu, nichts gebrochen.
    s = evaluateAll(done(s, 'g', [7]), day(8))
    expect(s.habits.g!.formation).toMatchObject({ doneDays: 6, missedInRow: 0 })
    expect(s.habits.g!.lifecycle).toBe('forming')
  })

  it('zweimal am selben Tag: der letzte zählt; zurück zum alten Rhythmus hinterlässt keinen Eintrag', () => {
    let s = world([ANCHOR, { id: 'b' }])
    s = updateBlock(s, 'b', { rhythm: MO_DO }, day(4))
    s = updateBlock(s, 'b', { rhythm: EVERY_3 }, day(4))
    expect(s.habits.b!.rhythms).toEqual([{ since: day(4), rhythm: EVERY_3 }])
    s = updateBlock(s, 'b', { rhythm: { kind: 'daily' } }, day(4))
    expect(s.habits.b!.rhythms).toBeUndefined()
    expect(updateBlock(s, 'b', { rhythm: { kind: 'daily' } }, day(4))).toBe(s)
  })

  it('der Anker bleibt täglich, ein leerer Rhythmus ändert nichts', () => {
    const s = world([ANCHOR, { id: 'b' }])
    expect(updateBlock(s, 'a', { rhythm: MO_DO }, D0).habits.a!.rhythms).toBeUndefined()
    expect(updateBlock(s, 'b', { rhythm: { kind: 'weekdays', days: [] as Weekday[] } }, D0)).toBe(s)
  })

  it('setzt auch das Bröckeln zurück – erst ab dem neuen Rhythmus zählt es wieder', () => {
    let s = evaluateAll(done(world([ANCHOR, { id: 'b' }]), 'a', [0, 1, 2]), day(3))
    expect(s.habits.b).toMatchObject({ skippedInRow: 3 })
    s = updateBlock(s, 'b', { rhythm: WEEKLY_MO }, day(3))
    expect(buildTowerVM(s, s.towers.t!, day(3)).blocks[1]).toMatchObject({ visual: 'solid', skips: 0, rest: true })
    s = evaluateAll(s, day(7))
    expect(s.habits.b).toMatchObject({ lifecycle: 'solid', skippedInRow: 0 })
  })
})

describe('Rhythmus – Stapeln, Fokus-Modus, Ansicht', () => {
  it('stapelt mit Rhythmus ab dem Starttag', () => {
    const s = stackBlock(world([ANCHOR]), 't', { title: 'Sport', color: 'rose', action: { kind: 'check' }, rhythm: { kind: 'weekdays', days: [3, 0] } }, day(1), ms(day(1)), 'g')
    expect(s.habits.g!.rhythms).toEqual([{ since: day(1), rhythm: MO_DO }])
    const vm = buildTowerVM(s, s.towers.t!, day(1)).blocks[1]!
    expect(vm).toMatchObject({ visual: 'forming', stones: 0, rest: true, nextDue: day(3), stonesPerCheck: 4 })
    expect(vm.wobbling).toBe(false)
  })

  it('der Fokus-Modus überspringt Blöcke mit Ruhetag', () => {
    const s = world([ANCHOR, { id: 'b', rhythm: MO_DO }, { id: 'c' }])
    const steps = createFocusSession('t', ['a', 'b', 'c'], s.habits, s.logs, day(1), 0)!.steps
    expect(steps.map((x) => x.status)).toEqual(['active', 'rest', 'pending'])
    const vm = buildTowerVM(s, s.towers.t!, day(1))
    expect(vm.nextBlock?.id).toBe('a')
    expect(buildTowerVM(done(s, 'a', [1]), s.towers.t!, day(1)).nextBlock?.id).toBe('c')
  })

  it('heute erledigt: der Geist zeigt schon die Würfel bis zum nächsten Termin', () => {
    const s = done(world([ANCHOR, { id: 'g', rhythm: MO_DO, formingFrom: D0 }]), 'g', [0])
    expect(buildTowerVM(s, s.towers.t!, D0).blocks[1]).toMatchObject({ stones: 3, stonesPerCheck: 3 })
  })

  it('Ruhetag ist kein Risiko – bröckeln an einem Ruhetag macht den Turm nicht „heute retten“', () => {
    let s = world([ANCHOR, { id: 'b', rhythm: WEEKLY_MO }])
    s = evaluateAll(s, day(1))
    const rest = buildTowerVM(s, s.towers.t!, day(1))
    expect(rest.blocks[1]!.visual).toBe('crumbling')
    expect(rest.atRisk).toBe(false)
    const dueAgain = evaluateAll(s, day(7))
    expect(buildTowerVM(dueAgain, dueAgain.towers.t!, day(7)).atRisk).toBe(true)
  })

  it('der Verlauf zählt nur fällige Blöcke', () => {
    const s = world([ANCHOR, { id: 'b', rhythm: MO_DO }])
    const on = blocksOnDay(s, 't')
    expect(on(D0).map((h) => h.id)).toEqual(['a', 'b'])
    expect(on(day(1)).map((h) => h.id)).toEqual(['a'])
  })
})

describe('Rhythmus – Nachtragen', () => {
  it('nur an Terminen: An einem Ruhetag lässt sich der Block nicht abhaken', () => {
    const s = evaluateAll(world([ANCHOR, { id: 'b', rhythm: MO_DO }]), day(5))
    expect(canEditDay(s, 't', day(1), day(5))).toBe(true)
    expect(setPastDone(s, 't', day(1), { b: true }, day(5), ms(day(5)))).toBe(s)
  })

  it('ein nachgetragener Termin heilt den bröckelnden Block, als wäre er damals erledigt worden', () => {
    const base = done(world([ANCHOR, { id: 'b', rhythm: WEEKLY_MO }]), 'a', [0, 1, 2, 3, 4])
    const s = evaluateAll(base, day(5))
    expect(s.habits.b).toMatchObject({ skippedInRow: 1, skippedDays: 7 })
    const r = setPastDone(s, 't', D0, { b: true }, day(5), ms(day(5)))
    expect(r.habits.b).toMatchObject({ lifecycle: 'solid', skippedInRow: 0 })
    expect(r.habits.b!.skippedDays).toBeUndefined()
    expect(r.events.filter((e) => e.type === 'block_crumbling')).toEqual([])
  })

  it('ein nachgetragener Termin bringt dem Geist seine Würfel – genau wie Tag für Tag ausgewertet', () => {
    const base = world([ANCHOR, { id: 'g', rhythm: MO_DO, formingFrom: D0 }])
    const s = evaluateAll(done(base, 'g', [3]), day(5))
    const r = setPastDone(s, 't', D0, { g: true }, day(5), ms(day(5)))
    const direct = evaluateAll(done(base, 'g', [0, 3]), day(5))
    expect(r.habits.g).toEqual(direct.habits.g)
    expect(r.habits.g!.formation!.doneDays).toBe(7)
  })

  it('rechnet über einen Rhythmus-Wechsel hinweg richtig zurück', () => {
    // Fester, täglicher Block: Tag 0 und 1 verpasst, an Tag 2 (Mi) auf Mo + Do umgestellt.
    let s = done(world([ANCHOR, { id: 'b' }]), 'a', [0, 1, 2, 3, 4, 5])
    s = evaluateAll(s, day(2)) // Tag 0 und 1 verpasst → bröckelt
    s = updateBlock(s, 'b', { rhythm: MO_DO }, day(2))
    s = evaluateAll(s, day(5)) // Ruhetag Mi, Do (Tag 3) verpasst, Fr Ruhetag
    const direct = s
    expect(direct.habits.b).toMatchObject({ skippedInRow: 1, skippedDays: 4 })
    // Tag 1 nachtragen: vor dem Wechsel – danach zählt es ohnehin neu, am Stand ändert sich nichts.
    const r = setPastDone(s, 't', day(1), { b: true }, day(5), ms(day(5)))
    expect(r.habits.b).toMatchObject({ skippedInRow: 1, skippedDays: 4 })
  })
})

describe('Rhythmus – Auswertung', () => {
  it('liefert beim Nachholen dasselbe wie Tag für Tag', () => {
    let s = world([ANCHOR, { id: 'b', rhythm: MO_DO }, { id: 'c', rhythm: EVERY_3 }, { id: 'g', rhythm: WEEKLY_MO, formingFrom: D0 }])
    s = done(done(done(s, 'a', [0, 1, 2, 3, 7, 8]), 'c', [2, 8]), 'g', [0, 14])
    const once = evaluateAll(s, day(20), 0)
    let step = s
    for (let n = 1; n <= 20; n++) step = evaluateAll(step, day(n), 0)
    expect(step.habits).toEqual(once.habits)
    expect(step.towers).toEqual(once.towers)
    expect(detail(step.events)).toEqual(detail(once.events))
  })
})

describe('Rhythmus – Texte', () => {
  const notify = { time: '20:00', remind: true, warn: true }

  it('Erinnerung: Blöcke mit Ruhetag zählen nicht mit', () => {
    const s = world([ANCHOR, { id: 'b', rhythm: MO_DO }])
    const vm = (st: DomainState, d: ISODate) => buildTowerVM(st, st.towers.t!, d)
    expect(towerMessage(vm(s, day(1)), notify, day(1))?.body).toBe('Zeit zum Stapeln! Los geht\'s mit „a“.')
    expect(towerMessage(vm(done(s, 'a', [1]), day(1)), notify, day(1))).toBeNull()
    expect(towerMessage(vm(done(s, 'a', [0]), D0), notify, D0)?.body).toBe('Noch 1 von 2 Blöcken offen – weiter mit „b“.')
  })

  it('Warnung am nächsten Termin: wöchentlich verpasst heißt „letzte Woche“', () => {
    const s = evaluateAll(done(world([ANCHOR, { id: 'g', rhythm: WEEKLY_MO, formingFrom: D0 }]), 'a', [7]), day(7))
    expect(towerMessage(buildTowerVM(s, s.towers.t!, day(7)), notify, day(7))?.body).toBe(
      '„g“ wackelt – letzte Woche verpasst. Heute erledigen, sonst bricht der Geist weg.',
    )
    // An einem Ruhetag dazwischen keine Warnung.
    const rest = evaluateAll(done(world([ANCHOR, { id: 'g', rhythm: WEEKLY_MO, formingFrom: D0 }]), 'a', [3]), day(3))
    expect(towerMessage(buildTowerVM(rest, rest.towers.t!, day(3)), { ...notify, remind: false }, day(3))).toBeNull()
  })

  it('Neuigkeiten nennen den nächsten Termin statt „heute“', () => {
    const s = evaluateAll(world([ANCHOR, { id: 'b', rhythm: WEEKLY_MO }, { id: 'g', rhythm: MO_DO, formingFrom: D0 }]), day(1))
    const crumbling = s.events.find((e) => e.type === 'block_crumbling')!
    const wobbling = s.events.find((e) => e.type === 'formation_wobbling')!
    expect(describeEvent(crumbling, s, day(1)).body).toBe('Gestern verpasst. Erledige ihn am Montag, dann steht er wieder – sonst fällt er bald ab.')
    expect(describeEvent(wobbling, s, day(1)).body).toBe(
      'Gestern verpasst. Am Donnerstag erledigen – wer zweimal hintereinander verpasst, verliert den Block.',
    )
  })
})
