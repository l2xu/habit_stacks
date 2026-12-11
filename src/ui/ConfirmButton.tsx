import { useEffect, useState, type ReactNode } from 'react'
import { PixelButton } from './PixelButton'
import { PixelIcon } from './PixelIcon'
import type { PixelSprite } from './sprites'
import { HoverTip } from './Tip'

type ConfirmButtonProps = {
  onConfirm: () => void
  danger?: boolean
  disabled?: boolean
  className?: string
} & (
  | { children: ReactNode; icon?: undefined; label?: undefined }
  /** Nur ein Icon; `label` ist Vorlesetext und Tooltip. Nach dem ersten Tipp steht „Sicher?“ darin. */
  | { icon: PixelSprite; label: string; children?: undefined }
)

/** Zweistufig statt Browser-Dialog: erster Tipp fragt nach, zweiter führt aus. */
export function ConfirmButton({ onConfirm, danger, disabled, className, children, icon, label }: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const id = window.setTimeout(() => setArmed(false), 3000)
    return () => window.clearTimeout(id)
  }, [armed])

  const size = className ?? (icon ? (armed ? 'h-11 px-3' : 'size-11') : 'h-10 w-28')
  const button = (
    <PixelButton
      disabled={disabled}
      aria-label={icon && !armed ? label : undefined}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      className={`shrink-0 text-[15px] font-semibold ${size} ${armed && danger ? 'px-danger text-paper' : armed ? 'px-gold' : ''}`}
    >
      {armed ? 'Sicher?' : icon ? <PixelIcon sprite={icon} px={2} /> : children}
    </PixelButton>
  )
  return icon ? <HoverTip content={label}>{button}</HoverTip> : button
}
