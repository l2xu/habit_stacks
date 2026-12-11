import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { PixelButton } from './PixelButton'
import { PixelIcon } from './PixelIcon'
import type { PixelSprite } from './sprites'
import { HoverTip } from './Tip'

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: PixelSprite
  /** Vorlesetext; mit der Maus auch als Tooltip. */
  label: string
  /** Tooltip, falls er vom Vorlesetext abweichen soll. */
  tip?: ReactNode
  variant?: 'stone' | 'go' | 'paper'
  px?: number
  iconClassName?: string
  iconColors?: Record<string, string>
  /** Zusätzlich im Knopf, z. B. ein Hinweis-Punkt. */
  children?: ReactNode
}

/** Quadratischer Pixel-Knopf nur mit Icon. */
export function IconButton({ icon, label, tip, px = 2, iconClassName, iconColors, className = 'size-11', children, ...rest }: IconButtonProps) {
  return (
    <HoverTip content={tip ?? label}>
      <PixelButton aria-label={label} className={className} {...rest}>
        <PixelIcon sprite={icon} px={px} className={iconClassName} colors={iconColors} />
        {children}
      </PixelButton>
    </HoverTip>
  )
}
