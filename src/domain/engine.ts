import { addDays, dateOf, diffDays } from './dates'
import { newId } from './id'
import { crumblesWith, fallsWith, gapAfter, isDue, missedDays, rhythmStartsOn } from './rhythm'
import type { DomainState, FormationProgress, Habit, ID, ISODate, ISODateTime, RulesConfig, Tower, TowerEvent } from './types'

/**
 * Regel-Engine – Überblick: README.md, Abschnitt „Spielregeln in Kürze“.
 *
 * Wertet jeden abgeschlossenen Tag seit `lastEvaluatedOn` bis gestern aus; heute bleibt offen.
 * Reine Funktion und idempotent: Ein zweiter Aufruf mit demselben `today` gibt
 * dieselbe Referenz zurück. Mehrere Tage auf einmal nachzuholen ergibt dasselbe wie
 * Tag für Tag (siehe engine.test.ts).
 */
export function evaluateAll(state: DomainState, today: ISODate, nowMs = Date.now()): DomainState {
  const through = addDays(today, -1)
  // Neuer, leerer Zustand: nichts nachzuholen, Cursor auf gestern setzen.
  if (state.lastEvaluatedOn === null) return { ...state, lastEvaluatedOn: through }
  if (state.lastEvaluatedOn >= through) return state

  const ctx: Ctx = {
    towers: { ...state.towers },
    habits: { ...state.habits },
    events: [],
    rules: state.rules,
    dayStartsAtHour: state.settings.dayStartsAtHour,
    now: new Date(nowMs).toISOString(),
    isDone: (habitId, date) => `${habitId}|${date}` in state.logs,
  }

  for (let d = addDays(state.lastEvaluatedOn, 1); d <= through; d = addDays(d, 1)) {
    for (const towerId of state.towerOrder) evaluateTowerDay(ctx, towerId, d)
  }

  return {
    ...state,
    towers: ctx.towers,
    habits: ctx.habits,
    events: ctx.events.length ? [...state.events, ...ctx.events] : state.events,
    lastEvaluatedOn: through,
  }
}

/**
 * Wertet einen einzelnen Turm für die Tage `from` … `through` aus – fürs Nachtragen (`domain/retro.ts`), nachdem
 * der Turm auf den Stand vor `from` zurückgerechnet wurde. `lastEvaluatedOn` bleibt unverändert.
 * Gibt den neuen Zustand und die dabei entstandenen Ereignisse zurück (noch nicht in `events` eingetragen).
 */
export function evaluateTowerRange(
  state: DomainState,
  towerId: ID,
  from: ISODate,
  through: ISODate,
  nowMs = Date.now(),
): { state: DomainState; events: TowerEvent[] } {
  const ctx: Ctx = {
    towers: { ...state.towers },
    habits: { ...state.habits },
    events: [],
    rules: state.rules,
    dayStartsAtHour: state.settings.dayStartsAtHour,
    now: new Date(nowMs).toISOString(),
    isDone: (habitId, date) => `${habitId}|${date}` in state.logs,
  }
  for (let d = from; d <= through; d = addDays(d, 1)) evaluateTowerDay(ctx, towerId, d)
  return { state: { ...state, towers: ctx.towers, habits: ctx.habits }, events: ctx.events }
}

/**
 * Das letzte fehlende Häkchen macht den Geist sofort fest – noch am selben Tag, nicht erst am nächsten Morgen.
 * Aufruf direkt nach dem Häkchen (Log für `date` liegt schon vor). Schreibt `block_solidified` als Neuigkeit;
 * die Engine wertet den Block am nächsten Morgen dann als festen Block aus (an `date` erledigt).
 * Gibt dieselbe Referenz zurück, wenn nichts zu tun ist.
 */
export function solidifyOnCompletion(state: DomainState, habitId: ID, date: ISODate, nowMs = Date.now()): DomainState {
  const habit = state.habits[habitId]
  const f = habit?.formation
  if (!habit || habit.lifecycle !== 'forming' || !f || !isDue(habit, date)) return state
  if (!(`${habitId}|${date}` in state.logs)) return state
  // `doneDays` stimmt nur, wenn die Engine bis gestern ausgewertet hat und `date` selbst noch offen ist.
  if (state.lastEvaluatedOn === null || state.lastEvaluatedOn < addDays(date, -1)) return state
  if (f.evaluatedThrough !== null && f.evaluatedThrough >= date) return state
  const doneDays = f.doneDays + gapAfter(habit, date)
  if (doneDays < state.rules.formationDays) return state

  const ctx: Ctx = {
    towers: state.towers,
    habits: { ...state.habits },
    events: [],
    rules: state.rules,
    dayStartsAtHour: state.settings.dayStartsAtHour,
    now: new Date(nowMs).toISOString(),
    isDone: () => true,
  }
  solidify(ctx, habit.towerId, habit, { ...f, doneDays, missedInRow: 0, evaluatedThrough: date }, date)
  return { ...state, habits: ctx.habits, events: [...state.events, ...ctx.events] }
}

/** Ab diesem Tag zählt ein neu gestapelter Block: morgen, wenn heute schon ein Block im Turm fest wurde, sonst heute. */
export function stackStartDay(s: Pick<DomainState, 'towers' | 'habits'>, towerId: ID, today: ISODate): ISODate {
  const solidifiedToday = (s.towers[towerId]?.blockIds ?? []).some((id) => s.habits[id]?.formation?.solidifiedOn === today)
  return solidifiedToday ? addDays(today, 1) : today
}

/** Verfestigte, gestapelte Blöcke von unten nach oben. */
export function solidBlockIds(tower: Pick<Tower, 'blockIds'>, habits: Record<ID, Habit>): ID[] {
  return tower.blockIds.filter((id) => {
    const h = habits[id]
    return h?.role === 'stacked' && h.lifecycle === 'solid'
  })
}

/** War der Turm an Tag d pausiert (laufende oder frühere Pause)? Dann zählt der Tag für ihn nicht. */
export function isPausedOn(tower: Pick<Tower, 'pausedSince' | 'pauses'>, d: ISODate): boolean {
  if (tower.pausedSince !== undefined && d >= tower.pausedSince) return true
  return tower.pauses?.some((r) => r.from <= d && d <= r.to) ?? false
}

// ───────────────────────────── Interna ─────────────────────────────

interface Ctx {
  /** Arbeitskopien (copy-on-write): einzelne Einträge werden ersetzt, nie verändert. */
  towers: Record<ID, Tower>
  habits: Record<ID, Habit>
  events: TowerEvent[]
  rules: RulesConfig
  dayStartsAtHour: number
  now: ISODateTime
  isDone: (habitId: ID, date: ISODate) => boolean
}

type NewEvent = TowerEvent extends infer E ? (E extends TowerEvent ? Omit<E, 'id' | 'createdAt'> : never) : never

function emit(ctx: Ctx, event: NewEvent) {
  ctx.events.push({ ...event, id: newId(), createdAt: ctx.now } as TowerEvent)
}

/** Ein abgefallener fester Block und die Ebene, auf der er stand (für die Animation). */
interface Fallen {
  id: ID
  level: number
}

function evaluateTowerDay(ctx: Ctx, towerId: ID, d: ISODate) {
  const tower = ctx.towers[towerId]
  if (!tower) return
  // Neuer Rhythmus ab d: Wackeln und Bröckeln zählen neu – auch an einem Pausentag.
  for (const id of tower.blockIds) restartCounts(ctx, id, d)
  if (isPausedOn(tower, d) || dateOf(tower.createdAt, ctx.dayStartsAtHour) > d) return
  // Zuerst die Blöcke, die zu Tagesbeginn schon fest waren – ein heute verfestigter Geist zählt noch nicht.
  const fallen = evaluateSolids(ctx, towerId, d)
  // Normalerweise höchstens ein Geist (`maxFormingPerTower`); nach dem Nachtragen können es kurz zwei sein.
  const forming = ctx.towers[towerId]!.blockIds.flatMap((id) => {
    const h = ctx.habits[id]
    return h?.lifecycle === 'forming' ? [h] : []
  })
  for (const h of forming) evaluateFormation(ctx, towerId, h, d)
  if (fallen.length > 0) reportFalls(ctx, towerId, fallen, d)
}

/** Ein Block verlässt den Turm (gebrochen oder abgefallen) und wandert in den Schutthaufen. */
function removeBlock(ctx: Ctx, towerId: ID, habitId: ID) {
  const t = ctx.towers[towerId]!
  ctx.towers[towerId] = {
    ...t,
    blockIds: t.blockIds.filter((id) => id !== habitId),
    lostBlockIds: [...t.lostBlockIds, habitId],
  }
}

/** Beginnt an Tag d ein neuer Rhythmus, starten verpasste Termine und Tage bei 0 – Würfel bleiben. */
function restartCounts(ctx: Ctx, habitId: ID, d: ISODate) {
  const h = ctx.habits[habitId]
  if (!h || !rhythmStartsOn(h, d)) return
  if (h.lifecycle === 'solid' && missedDays(h) > 0) ctx.habits[habitId] = withSkips(h, 0, 0)
  const f = h.formation
  if (h.lifecycle === 'forming' && f && f.missedInRow > 0 && (f.evaluatedThrough === null || f.evaluatedThrough < d)) {
    ctx.habits[habitId] = { ...h, formation: { ...f, missedInRow: 0 } }
  }
}

/** Verpasste Termine und die Tage, die sie abdecken. `skippedDays` steht nur da, wenn es von `skippedInRow` abweicht. */
function withSkips(h: Habit, missed: number, days: number): Habit {
  const next: Habit = { ...h, skippedInRow: missed }
  if (days !== missed) next.skippedDays = days
  else delete next.skippedDays
  return next
}

/**
 * Feste Blöcke an Tag d, von oben nach unten. Ruhetag → nichts passiert. Erledigt → wieder sicher. Nicht erledigt →
 * übersprungen, auch wenn der ganze Turm nichts hatte; der Termin zählt so viele Tage, wie bis zum nächsten vergehen:
 * ab `skip.crumbleAfter` Tagen bröckelt der Block, ab `skip.fallAfter` fällt er ab (`fallsWith`) – egal, wo er im
 * Turm steht. Gibt die abgefallenen Blöcke zurück (von oben nach unten).
 */
function evaluateSolids(ctx: Ctx, towerId: ID, d: ISODate): Fallen[] {
  const { skip } = ctx.rules
  const fallen: Fallen[] = []
  for (const id of solidBlockIds(ctx.towers[towerId]!, ctx.habits).toReversed()) {
    const h = ctx.habits[id]!
    if (!isDue(h, d)) continue
    const before = { missed: h.skippedInRow ?? 0, days: missedDays(h) }
    if (ctx.isDone(id, d)) {
      if (before.missed === 0 && before.days === 0) continue
      ctx.habits[id] = withSkips(h, 0, 0)
      if (crumblesWith(skip, before.days)) emit(ctx, { type: 'block_recovered', towerId, habitId: id, date: d })
      continue
    }
    const missed = before.missed + 1
    const days = before.days + gapAfter(h, d)
    if (fallsWith(skip, missed, days)) {
      fallen.push({ id, level: ctx.towers[towerId]!.blockIds.indexOf(id) })
      ctx.habits[id] = { ...withSkips(h, missed, days), lifecycle: 'fallen', endedAt: ctx.now }
      removeBlock(ctx, towerId, id)
      continue
    }
    ctx.habits[id] = withSkips(h, missed, days)
    if (!crumblesWith(skip, before.days) && crumblesWith(skip, days)) emit(ctx, { type: 'block_crumbling', towerId, habitId: id, date: d })
  }
  return fallen
}

/**
 * Meldet die abgefallenen Blöcke eines Tages. Steht danach über dem Anker nichts mehr und waren es mindestens zwei,
 * ist der Turm eingestürzt – ein Ereignis für alle. Sonst einzeln, von oben nach unten.
 */
function reportFalls(ctx: Ctx, towerId: ID, fallen: Fallen[], d: ISODate) {
  const standing = ctx.towers[towerId]!.blockIds.some((id) => ctx.habits[id]?.role === 'stacked')
  if (fallen.length >= 2 && !standing) {
    emit(ctx, { type: 'tower_collapsed', towerId, habitIds: fallen.map((f) => f.id).toReversed(), date: d })
    return
  }
  for (const f of fallen) emit(ctx, { type: 'block_fallen', towerId, habitId: f.id, level: f.level, date: d })
}

/**
 * Verfestigung des Geister-Blocks für Tag d nach „Nie zweimal verpassen“: Ruhetag → nichts passiert;
 * erledigt → Würfel für die Tage bis zum nächsten Termin (täglich einer); einzelner verpasster Termin → wackelt;
 * mehr verpasste Termine als die Gnadenfrist → Bruch.
 */
function evaluateFormation(ctx: Ctx, towerId: ID, habit: Habit, d: ISODate) {
  const f = habit.formation
  if (!f || d < f.startedOn || (f.evaluatedThrough !== null && f.evaluatedThrough >= d)) return
  const { formationDays, formationGraceDays } = ctx.rules

  // Schon genug erledigte Tage (z. B. nach einer Regeländerung): sofort verfestigen.
  if (f.doneDays >= formationDays) {
    solidify(ctx, towerId, habit, { ...f, evaluatedThrough: d }, d)
    return
  }
  if (!isDue(habit, d)) {
    ctx.habits[habit.id] = { ...habit, formation: { ...f, evaluatedThrough: d } }
    return
  }

  let { doneDays, missedInRow } = f
  if (ctx.isDone(habit.id, d)) {
    doneDays += gapAfter(habit, d)
    missedInRow = 0
  } else if (missedInRow < formationGraceDays) {
    missedInRow++
    emit(ctx, { type: 'formation_wobbling', towerId, habitId: habit.id, date: d })
  } else {
    ctx.habits[habit.id] = {
      ...habit,
      lifecycle: 'broken',
      endedAt: ctx.now,
      formation: { ...f, missedInRow: missedInRow + 1, brokenOn: d, evaluatedThrough: d },
    }
    const level = ctx.towers[towerId]!.blockIds.indexOf(habit.id)
    removeBlock(ctx, towerId, habit.id)
    emit(ctx, { type: 'block_broken', towerId, habitId: habit.id, onDay: diffDays(d, f.startedOn) + 1, level, date: d })
    return
  }

  const next = { ...f, doneDays, missedInRow, evaluatedThrough: d }
  if (doneDays >= formationDays) solidify(ctx, towerId, habit, next, d)
  else ctx.habits[habit.id] = { ...habit, formation: next }
}

function solidify(ctx: Ctx, towerId: ID, habit: Habit, f: FormationProgress, d: ISODate) {
  ctx.habits[habit.id] = { ...habit, lifecycle: 'solid', wasSolid: true, formation: { ...f, solidifiedOn: d } }
  emit(ctx, { type: 'block_solidified', towerId, habitId: habit.id, date: d })
}
