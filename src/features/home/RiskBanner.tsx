import type { ISODate, TowerVM } from '@/domain/types'
import { plainTitle } from '@/features/editor/blockDraft'
import { capitalize, comingDay, missedDay } from '@/features/news/news'
import { useToday } from '@/hooks/useToday'
import { PixelIcon } from '@/ui/PixelIcon'
import { INFO, WARN } from '@/ui/sprites'
import { Tip } from '@/ui/Tip'

/** Höhe der Warnzeile – die Kamera rechnet damit. */
const RISK_H = 32

interface Risk {
  /** Kurz, steht in der Zeile. */
  title: string
  /** Was zu tun ist und der Countdown – hinter dem ⓘ. */
  detail: string
}

const inDays = (n: number) => (n <= 1 ? 'morgen früh' : `in ${n} Tagen`)

/** Countdown: wann ohne Häkchen der erste Block fällt bzw. der Turm einstürzt. */
function fallLine(tower: TowerVM): string | null {
  if (tower.fallIn === null) return null
  const crumbling = tower.blocks.filter((b) => b.visual === 'crumbling' && !b.doneToday)
  if (tower.collapsing) return `Ohne Häkchen stürzt der Turm spätestens ${inDays(Math.max(...crumbling.map((b) => b.fallIn ?? 1)))} ein.`
  const first = crumbling.find((b) => b.fallIn === tower.fallIn)
  return `${first ? `„${plainTitle(first.title)}“` : 'Ein Block'} fällt ohne Häkchen ${inDays(tower.fallIn)} ab.`
}

/**
 * Was heute verloren gehen kann – das Schlimmste zuerst; null = alles sicher (oder pausiert). Wackelt oder bröckelt
 * nur ein Block mit Ruhetag, nennt der Tooltip seinen nächsten Termin.
 */
function riskOf(tower: TowerVM, today: ISODate): Risk | null {
  if (tower.pausedSince) return null
  const fall = fallLine(tower)
  const todo = (what: string) => (fall ? `${what} ${fall}` : what)
  if (tower.collapsing) return { title: 'Turm bröckelt', detail: todo('Heute alles erledigen!') }
  const open = tower.blocks.filter((b) => !b.doneToday && !b.rest)
  const wobbling = open.find((b) => b.wobbling)
  if (wobbling) {
    return {
      title: `„${plainTitle(wobbling.title)}“ wackelt`,
      detail: `${capitalize(missedDay(wobbling.prevDue, today))} verpasst – heute nicht nochmal, sonst bricht er weg.`,
    }
  }
  const crumbling = open.filter((b) => b.visual === 'crumbling')
  if (crumbling.length > 1) return { title: `${crumbling.length} Blöcke bröckeln`, detail: todo('Heute erledigen!') }
  if (crumbling[0]) return { title: `„${plainTitle(crumbling[0].title)}“ bröckelt`, detail: todo('Heute erledigen!') }
  const later = tower.blocks.find((b) => b.rest && !b.upcoming && (b.wobbling || b.visual === 'crumbling'))
  if (!later) return null
  return {
    title: `„${plainTitle(later.title)}“ ${later.wobbling ? 'wackelt' : 'bröckelt'}`,
    detail: `${capitalize(later.nextDue ? comingDay(later.nextDue, today) : 'beim nächsten Mal')} erledigen!`,
  }
}

/** Platz, den die Warnung unter der Kopfzeile braucht (0 = keine Warnung). */
export function riskHeight(tower: TowerVM | null, today: ISODate): number {
  return tower && riskOf(tower, today) ? RISK_H : 0
}

/**
 * Warnung unter der Kopfzeile der Detailansicht – eine kurze Zeile, wenn ein Block bröckelt oder ein Geist wackelt.
 * Was zu tun ist und wann etwas fällt, steht im Tooltip. Der Streak steht unten in der Leiste.
 */
export function RiskBanner({ tower }: { tower: TowerVM }) {
  const today = useToday()
  const risk = riskOf(tower, today)
  if (!risk) return null

  return (
    <section className="flex px-4 pt-3" aria-label={`Warnung für ${tower.name}`}>
      <Tip
        content={risk.detail}
        label={`${risk.title} – Details`}
        className="pointer-events-auto flex min-w-0 cursor-help items-center gap-2 text-left text-[17px] leading-none font-semibold text-brick outline-none focus-visible:outline-2 focus-visible:outline-focus"
      >
        <PixelIcon sprite={WARN} px={1.5} className="shrink-0" />
        <span className="truncate">{risk.title}</span>
        <PixelIcon sprite={INFO} px={1.5} colors={{ X: '#c9633a' }} className="shrink-0" />
      </Tip>
    </section>
  )
}
