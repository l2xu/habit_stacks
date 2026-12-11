import { useState } from 'react'
import { diffDays } from '@/domain/dates'
import { isPausedOn } from '@/domain/engine'
import type { DayMark, Habit, ID, ISODate } from '@/domain/types'
import { plainTitle } from '@/features/editor/blockDraft'
import { BlockThumb } from '@/features/world/BlockThumb'
import { useToday } from '@/hooks/useToday'
import { sfx } from '@/store/sfx'
import { useTowerHistory, useTowerVM, type TowerHistory } from '@/store/selectors'
import { useAppStore } from '@/store/useAppStore'
import { IconButton } from '@/ui/IconButton'
import { useLoop } from '@/ui/Loop'
import { PanelHeader } from '@/ui/PanelHeader'
import { PixelIcon } from '@/ui/PixelIcon'
import { ARROW, CALENDAR, CHECK, FLAME, LOCK, RUBBLE, TROPHY, type PixelSprite } from '@/ui/sprites'
import { HoverTip, Tip } from '@/ui/Tip'
import { daysLabel, streakTitle } from './streak'

const pad = (n: number) => String(n).padStart(2, '0')
const local = (d: ISODate) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, day, 12)
}
const monthOf = (d: ISODate) => d.slice(0, 7)
function shiftMonth(month: string, n: number): string {
  const d = local(`${month}-01`)
  d.setMonth(d.getMonth() + n)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}
/** Tage eines Monats im Raster Mo–So; null = Lücke vor dem Ersten. */
function monthCells(month: string): (ISODate | null)[] {
  const first = local(`${month}-01`)
  const lead = (first.getDay() + 6) % 7
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${pad(i + 1)}`)]
}

const MONTH = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' })
const LONG = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

function dayTitle(date: ISODate, today: ISODate): string {
  const long = LONG.format(local(date))
  const n = diffDays(today, date)
  return n === 0 ? `Heute · ${long}` : n === 1 ? `Gestern · ${long}` : long
}

const MARK_LABEL: Record<DayMark, string> = {
  done: 'alles erledigt',
  partial: 'teilweise erledigt',
  missed: 'verpasst',
  pending: 'noch offen',
  paused: 'pausiert',
  none: '',
}

const BOX: Record<DayMark, string> = {
  done: 'border-ink bg-moss',
  partial: 'border-ink bg-[linear-gradient(135deg,var(--color-moss)_50%,transparent_50%)]',
  missed: 'border-ink-soft/70',
  pending: 'border-ink border-dashed',
  paused: 'border-ink-soft/50 bg-ink-soft/15',
  none: 'border-transparent',
}

const LEGEND = [
  ['done', 'Alles erledigt'],
  ['partial', 'Teilweise'],
  ['missed', 'Verpasst'],
  ['pending', 'Heute offen'],
  ['paused', 'Pausiert'],
] as const satisfies readonly (readonly [DayMark, string])[]

/** Streak-Overlay: der ganze Verlauf eines Turms als Monatskalender. Antippen zeigt, was an dem Tag erledigt war. */
export function StreakSheet({ towerId, onClose }: { towerId: ID; onClose: () => void }) {
  const today = useToday()
  const vm = useTowerVM(towerId, today)
  const history = useTowerHistory(towerId, today)
  const tower = useAppStore((s) => s.towers[towerId])
  const [month, setMonth] = useState(() => monthOf(today))
  const [selected, setSelected] = useState<ISODate | null>(null)
  if (!vm || !history || !tower) return null

  const select = (d: ISODate) => {
    sfx('tap')
    setSelected(d)
    setMonth(monthOf(d))
  }

  const minMonth = monthOf(history.created)
  const maxMonth = monthOf(today)

  return (
    <>
      <PanelHeader
        title={
          <span className="flex items-center gap-2">
            {streakTitle(vm.streak)}
            {vm.streak > 0 && <PixelIcon sprite={FLAME} px={2} className="shrink-0" />}
          </span>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="min-w-0 truncate">{vm.name}</span>
            <Stat icon={TROPHY} value={history.best} tip={`Rekord: ${daysLabel(history.best)} am Stück`} />
            <Stat icon={CALENDAR} value={history.activeTotal} tip={`${daysLabel(history.activeTotal)} mit mindestens einem Häkchen`} />
          </span>
        }
        onClose={onClose}
      />

      <div className="mt-4 flex items-center gap-2">
        <IconButton
          icon={ARROW}
          px={1.5}
          iconClassName="-rotate-90"
          label="Voriger Monat"
          disabled={month <= minMonth}
          onClick={() => setMonth(shiftMonth(month, -1))}
          className="size-10 shrink-0"
        />
        <div className="flex flex-1 items-center justify-center gap-2">
          <h3 className="text-[17px] leading-none font-semibold" aria-live="polite">
            {MONTH.format(local(`${month}-01`))}
          </h3>
          <Tip label="Legende" content={<Legend />} />
        </div>
        <IconButton
          icon={ARROW}
          px={1.5}
          iconClassName="rotate-90"
          label="Nächster Monat"
          disabled={month >= maxMonth}
          onClick={() => setMonth(shiftMonth(month, 1))}
          className="size-10 shrink-0"
        />
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1.5">
        {WEEKDAYS.map((w) => (
          <span key={w} className="text-center font-micro text-[10px] leading-none text-ink-soft" aria-hidden>
            {w}
          </span>
        ))}
        {monthCells(month).map((d, i) =>
          d ? (
            <DayCell key={d} date={d} mark={history.markOn(d)} isToday={d === today} selected={d === selected} onSelect={() => select(d)} />
          ) : (
            <span key={`lead-${i}`} />
          ),
        )}
      </div>

      {selected && <DayDetail key={selected} date={selected} today={today} history={history} paused={isPausedOn(tower, selected)} />}
    </>
  )
}

/** Kennzahl unter dem Titel: Icon und Zahl, die Erklärung im Tooltip. */
function Stat({ icon, value, tip }: { icon: PixelSprite; value: number; tip: string }) {
  return (
    <Tip content={tip} label={tip} className="inline-flex shrink-0 cursor-help items-center gap-1.5 text-ink outline-none focus-visible:outline-2 focus-visible:outline-focus">
      <PixelIcon sprite={icon} px={1.5} />
      <span className="font-micro text-[12px] leading-none tabular-nums">{value}</span>
    </Tip>
  )
}

function Legend() {
  return (
    <ul className="grid gap-1.5">
      {LEGEND.map(([mark, label]) => (
        <li key={mark} className="flex items-center gap-2">
          {/* Kästchen auf hellem Grund wie im Kalender – die Blase selbst ist dunkel. */}
          <span className="grid size-[18px] shrink-0 place-items-center bg-paper">
            <span className={`block size-3 border-2 ${BOX[mark]}`} />
          </span>
          {label}
        </li>
      ))}
    </ul>
  )
}

interface DayCellProps {
  date: ISODate
  mark: DayMark
  isToday: boolean
  selected: boolean
  onSelect: () => void
}

function DayCell({ date, mark, isToday, selected, onSelect }: DayCellProps) {
  const n = Number(date.slice(8))
  // Vor dem Turmbau und in der Zukunft gibt es nichts zu sehen.
  if (mark === 'none') {
    return (
      <span className="grid h-10 place-items-center font-micro text-[11px] leading-none text-ink-soft/40" aria-hidden>
        {n}
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${LONG.format(local(date))}${isToday ? ' (heute)' : ''}: ${MARK_LABEL[mark]}`}
      className={`relative grid h-10 cursor-pointer place-items-center outline-offset-2 outline-focus ${selected ? 'outline-3' : 'focus-visible:outline-3'}`}
    >
      {mark === 'pending' ? <PendingBox /> : <span className={`absolute inset-0 border-2 ${BOX[mark]}`} />}
      {mark === 'paused' ? (
        <PixelIcon sprite={LOCK} px={1} className="relative opacity-70" />
      ) : (
        <span className={`relative font-micro text-[11px] leading-none ${isToday ? 'underline decoration-2 underline-offset-2' : ''}`}>{n}</span>
      )}
    </button>
  )
}

const PULSE = { values: { opacity: [0.45, 1, 0.45] }, duration: 1.4 }

/** Das heute noch offene Kästchen pulsiert. */
function PendingBox() {
  const ref = useLoop<HTMLSpanElement>(PULSE)
  return <span ref={ref} className={`absolute inset-0 border-2 ${BOX.pending}`} />
}

interface DayDetailProps {
  date: ISODate
  today: ISODate
  history: TowerHistory
  paused: boolean
}

/** Blöcke eines Tages in Routine-Reihenfolge (Anker zuerst), jeweils erledigt oder nicht. */
function DayDetail({ date, today, history, paused }: DayDetailProps) {
  const blocks = history.blocksOn(date)
  const done = blocks.filter((h) => history.isDone(h.id, date))

  return (
    <section className="mt-4 border-t-2 border-dashed border-ink/25 pt-3" aria-label={dayTitle(date, today)}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-[16px] leading-tight font-semibold">{dayTitle(date, today)}</h3>
        {paused ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[14px] text-ink-soft">
            <PixelIcon sprite={LOCK} px={1.5} />
            Pausiert
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5" aria-label={`${done.length} von ${blocks.length} erledigt`}>
            <PixelIcon sprite={CHECK} px={1.5} />
            <span className="font-micro text-[12px] leading-none tabular-nums">
              {done.length}/{blocks.length}
            </span>
          </span>
        )}
      </div>
      {!paused && (
        <ul className="mt-2 grid gap-1.5">
          {blocks.map((h) => (
            <DayBlockRow key={h.id} habit={h} done={history.isDone(h.id, date)} />
          ))}
        </ul>
      )}
    </section>
  )
}

const LOST: Partial<Record<Habit['lifecycle'], string>> = {
  broken: 'Weggebrochen – liegt im Schutthaufen',
  fallen: 'Abgefallen – liegt im Schutthaufen',
}

/** Ein Block an einem Tag: erledigt oder nicht; verlorene Blöcke mit Schutthaufen-Symbol. */
function DayBlockRow({ habit, done }: { habit: Habit; done: boolean }) {
  const lost = LOST[habit.lifecycle]
  return (
    <li className="px-frame flex min-h-11 items-center gap-2.5 py-1 pr-1.5 pl-2">
      <BlockThumb color={habit.color} size={28} className={habit.lifecycle === 'solid' ? '' : 'opacity-55'} />
      <span className="min-w-0 flex-1 truncate text-[16px] leading-tight font-semibold">{plainTitle(habit.title)}</span>
      {lost && (
        <HoverTip content={lost}>
          <span className="shrink-0">
            <PixelIcon sprite={RUBBLE} px={1.5} />
            <span className="sr-only">{lost}</span>
          </span>
        </HoverTip>
      )}
      <span className={`px-frame grid size-7 shrink-0 place-items-center [--px:2px] ${done ? 'px-go' : 'px-white'}`}>
        {done && <PixelIcon sprite={CHECK} px={1.5} colors={{ X: '#f4f2e8' }} />}
        <span className="sr-only">{done ? 'erledigt' : 'nicht erledigt'}</span>
      </span>
    </li>
  )
}
