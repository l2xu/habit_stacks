import { AnimatePresence, motion } from 'framer-motion'
import type { TowerVM } from '@/domain/types'
import { useUpdateStatus } from '@/features/update/appUpdate'
import { IconButton } from '@/ui/IconButton'
import { PixelIcon } from '@/ui/PixelIcon'
import { ARROW, GEAR, INFO, PLUS } from '@/ui/sprites'
import { Tip } from '@/ui/Tip'

/**
 * Höhe der Kopfzeile (24 px Abstand + 44 px Knöpfe); die Kamera rechnet damit. Der Abstand hält die Knöpfe
 * aus dem Schatten unter der Statusleiste.
 */
export const TOP_BAR_H = 68

interface TopBarProps {
  /** Detailansicht: Zurück, Turmname, Zahnrad (Turm bearbeiten). Ohne Turm: Übersicht mit Hilfe, Zahnrad und Plus. */
  tower: TowerVM | null
  /** Übersicht: ⓘ mit der Bedienung – erst, wenn es Türme gibt. */
  showHelp: boolean
  onBack: () => void
  onEdit: () => void
  onSettings: () => void
  onAdd: () => void
}

const swap = {
  initial: { opacity: 0, y: -6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: 0.2 },
}

export function TopBar({ tower, showHelp, onBack, onEdit, onSettings, onAdd }: TopBarProps) {
  // Neue Version bereit: kleiner Punkt am Zahnrad, geladen wird in den Einstellungen.
  const hasUpdate = useUpdateStatus() === 'available'
  return (
    <header className="relative flex items-end px-4" style={{ height: TOP_BAR_H }}>
      <AnimatePresence mode="wait" initial={false}>
        {tower ? (
          <motion.div key="tower" className="pointer-events-auto flex min-w-0 flex-1 items-center gap-3" {...swap}>
            <IconButton icon={ARROW} iconClassName="-rotate-90" label="Zur Übersicht" onClick={onBack} className="size-11 shrink-0" />
            <h1 className="min-w-0 flex-1 truncate text-[24px] leading-none font-bold">{tower.name}</h1>
            <IconButton icon={GEAR} label={`${tower.name} bearbeiten`} tip="Turm bearbeiten" onClick={onEdit} className="size-11 shrink-0" />
          </motion.div>
        ) : (
          <motion.div key="overview" className="flex flex-1 gap-2" {...swap}>
            <h1 className="sr-only">Habit Stacks – deine Türme</h1>
            {showHelp && (
              <Tip
                label="Bedienung"
                content={
                  <>
                    <strong className="font-semibold">Antippen:</strong> Turm ansehen
                    <br />
                    <strong className="font-semibold">Gedrückt halten:</strong> bearbeiten
                  </>
                }
                className="px-frame px-button px-stone pointer-events-auto grid size-11 cursor-help place-items-center outline-none"
              >
                <PixelIcon sprite={INFO} px={2} colors={{ X: '#2f3833' }} />
              </Tip>
            )}
            <IconButton
              icon={GEAR}
              label={hasUpdate ? 'Einstellungen – neue Version verfügbar' : 'Einstellungen'}
              onClick={onSettings}
              className="pointer-events-auto ml-auto size-11"
            >
              {hasUpdate && <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 bg-brick" />}
            </IconButton>
            <IconButton icon={PLUS} label="Neuen Turm bauen" onClick={onAdd} className="pointer-events-auto size-11" />
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
