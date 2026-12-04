import { AnimatePresence, motion } from 'framer-motion'
import { PixelButton } from '@/ui/PixelButton'
import { applyUpdate, checkForUpdate, useUpdateStatus, type UpdateStatus } from './appUpdate'

const HINT: Partial<Record<UpdateStatus, string>> = {
  checking: 'Suche nach Updates …',
  current: 'Du hast die neueste Version.',
  error: 'Konnte nicht prüfen. Bist du online?',
}

/** Unter der Versionsnummer: meldet eine neue Version und lädt sie mit einem Tipp. Sonst „Nach Updates suchen“. */
export function UpdateNotice() {
  const status = useUpdateStatus()
  if (import.meta.env.DEV) return null

  const ready = status === 'available' || status === 'updating'
  return (
    <div className="mb-2 grid justify-items-center gap-2">
      <AnimatePresence initial={false}>
        {ready && (
          <motion.div
            key="update"
            initial={{ y: 8, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 8, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            className="px-frame px-gold grid w-full gap-2 p-3"
            role="status"
          >
            <p className="text-[14px] leading-snug">
              <span className="font-semibold">Neue Version verfügbar.</span> Laden startet die App kurz neu, deine
              Daten bleiben erhalten.
            </p>
            <PixelButton
              variant="go"
              onClick={applyUpdate}
              disabled={status === 'updating'}
              className="h-10 text-[15px] font-semibold text-paper"
            >
              {status === 'updating' ? 'Wird geladen …' : 'Jetzt laden'}
            </PixelButton>
          </motion.div>
        )}
      </AnimatePresence>
      {!ready && (
        <button
          type="button"
          onClick={() => void checkForUpdate()}
          disabled={status === 'checking'}
          className="font-micro text-[10px] text-ink-soft underline decoration-1 underline-offset-2"
          aria-live="polite"
        >
          {HINT[status] ?? 'Nach Updates suchen'}
        </button>
      )}
    </div>
  )
}
