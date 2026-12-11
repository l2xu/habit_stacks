import type { TowerVM } from '@/domain/types'
import { pausedLabel } from '@/features/news/news'
import { streakTitle } from '@/features/streak/streak'
import { useToday } from '@/hooks/useToday'
import { PixelButton } from '@/ui/PixelButton'
import { PixelIcon } from '@/ui/PixelIcon'
import { CALENDAR, CHECK, FLAME, LOCK, PLAY } from '@/ui/sprites'
import { HoverTip } from '@/ui/Tip'

interface FocusDockProps {
  tower: TowerVM
  onStart: () => void
  /** Pausierter Turm: „Fortsetzen“ statt „Start“. */
  onResume: () => void
  /** Streak antippen: Overlay mit dem ganzen Verlauf als Kalender. */
  onStreak: () => void
}

/**
 * Leiste am unteren Rand der Detailansicht: links der Streak als Flamme mit Zahl (öffnet den Verlauf), rechts
 * „Start“ für den Fokus-Modus. Pausiert steht dort „Fortsetzen“, ist heute schon alles erledigt, ein Häkchen.
 */
export function FocusDock({ tower, onStart, onResume, onStreak }: FocusDockProps) {
  const today = useToday()
  const title = streakTitle(tower.streak)
  const paused = tower.pausedSince ? pausedLabel(tower.pausedSince, today) : null

  return (
    <section className="flex h-(--dock-h) flex-col justify-end px-3 pb-[calc(var(--safe-bottom)+12px)]" aria-label={tower.name}>
      <div className="px-frame pointer-events-auto flex items-center gap-2 py-2 pr-2 pl-1">
        <HoverTip content={paused ? `${paused} · ${title}` : `${title} – Verlauf ansehen`}>
          <button
            type="button"
            onClick={onStreak}
            aria-haspopup="dialog"
            aria-label={`${paused ? `${paused}, ` : ''}${title} – Verlauf ansehen`}
            className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2.5 text-left outline-none focus-visible:outline-3 focus-visible:outline-focus active:translate-y-px"
          >
            {paused ? (
              <PixelIcon sprite={LOCK} px={2.5} className="shrink-0" />
            ) : (
              <PixelIcon sprite={FLAME} px={2.5} className={`shrink-0 ${tower.streak === 0 ? 'opacity-35 grayscale' : ''}`} />
            )}
            <span className={`text-[24px] leading-none font-bold tabular-nums ${paused || tower.streak === 0 ? 'text-ink-soft' : ''}`}>{tower.streak}</span>
            <PixelIcon sprite={CALENDAR} px={2} className="ml-auto shrink-0 opacity-60" />
          </button>
        </HoverTip>

        {paused ? (
          <PixelButton variant="go" onClick={onResume} className="h-12 shrink-0 gap-2 px-3.5 text-[17px] font-semibold text-paper">
            <PixelIcon sprite={PLAY} px={2} />
            Fortsetzen
          </PixelButton>
        ) : tower.nextBlock ? (
          <PixelButton variant="go" onClick={onStart} className="h-12 shrink-0 gap-2 px-4 text-[17px] font-semibold text-paper">
            <PixelIcon sprite={PLAY} px={2} />
            Start
          </PixelButton>
        ) : (
          <span className="px-frame px-moss flex h-12 shrink-0 items-center gap-2 px-4 text-[16px] font-semibold">
            <PixelIcon sprite={CHECK} px={2} />
            Erledigt
          </span>
        )}
      </div>
    </section>
  )
}
