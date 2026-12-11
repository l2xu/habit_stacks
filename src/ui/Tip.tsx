import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PixelIcon } from './PixelIcon'
import { INFO } from './sprites'

/**
 * Tooltips: Erklärtexte liegen hinter einem kleinen ⓘ statt als Fließtext in der Oberfläche.
 * - `Tip`: Antippen öffnet und schließt die Blase (Touch), mit der Maus reicht Darüberfahren.
 * - `HoverTip`: nur für Maus und Tastatur – für Icon-Knöpfe, deren Antippen schon etwas tut.
 * Die Blase hängt in `document.body` (sonst schneidet das scrollende Sheet sie ab) und bleibt im App-Rahmen.
 * Es ist immer höchstens eine offen; Tippen daneben, Scrollen und Escape schließen sie.
 */

/** Schließt die gerade offene Blase, bevor eine andere aufgeht. */
let closeCurrent: (() => void) | null = null

const GAP = 6
const MARGIN = 8

interface TipProps {
  /** Inhalt der Blase. */
  content: ReactNode
  /** Vorlesetext des Auslösers. */
  label?: string
  /** Eigener Auslöser; ohne: kleines ⓘ. */
  children?: ReactNode
  /** Klassen des Auslösers – ersetzen die des ⓘ. */
  className?: string
}

export function Tip({ content, label = 'Mehr Infos', children, className }: TipProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const pointer = useRef<string>('')
  const { anchor, show, close, toggle } = useBubbleState(ref)
  useDismiss(anchor !== null, ref, close)
  const id = useId()

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-expanded={anchor !== null}
        aria-describedby={anchor ? id : undefined}
        onPointerDown={(e) => {
          pointer.current = e.pointerType
        }}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
        onPointerLeave={(e) => e.pointerType === 'mouse' && close()}
        onClick={(e) => {
          e.stopPropagation()
          // Mit der Maus ist die Blase schon offen – ein Klick soll sie nicht gleich wieder schließen.
          if (pointer.current === 'mouse') show()
          else toggle()
          pointer.current = ''
        }}
        className={className ?? 'relative -m-2 inline-grid shrink-0 cursor-help place-items-center p-2 align-middle outline-none focus-visible:outline-2 focus-visible:outline-focus'}
      >
        {children ?? <PixelIcon sprite={INFO} px={1.5} />}
      </button>
      <AnimatePresence>
        {anchor && (
          <Bubble anchor={anchor} id={id}>
            {content}
          </Bubble>
        )}
      </AnimatePresence>
    </>
  )
}

/** Blase für einen Icon-Knopf: erscheint beim Darüberfahren mit der Maus und bei Tastatur-Fokus. */
export function HoverTip({ content, children }: { content: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  const target = useRef<HTMLElement | null>(null)
  const { anchor, show, close } = useBubbleState(target)
  const id = useId()
  const grab = () => {
    target.current = (ref.current?.firstElementChild as HTMLElement | null) ?? null
    show()
  }

  return (
    // display: contents – der Knopf darin behält sein Layout.
    <span
      ref={ref}
      className="contents"
      onPointerEnter={(e) => e.pointerType === 'mouse' && grab()}
      onPointerLeave={close}
      onPointerDown={close}
      onFocus={(e) => e.target.matches(':focus-visible') && grab()}
      onBlur={close}
    >
      {children}
      <AnimatePresence>
        {anchor && (
          <Bubble anchor={anchor} id={id} passive>
            {content}
          </Bubble>
        )}
      </AnimatePresence>
    </span>
  )
}

function useBubbleState(ref: RefObject<HTMLElement | null>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const close = useCallback(() => setAnchor(null), [])
  const show = useCallback(() => {
    const el = ref.current
    if (!el) return
    if (closeCurrent !== close) closeCurrent?.()
    closeCurrent = close
    setAnchor(el)
  }, [ref, close])
  const toggle = useCallback(() => (anchor ? close() : show()), [anchor, close, show])
  useEffect(
    () => () => {
      if (closeCurrent === close) closeCurrent = null
    },
    [close],
  )
  return { anchor, show, close, toggle }
}

/** Tippen außerhalb des Auslösers, Escape (vor dem Sheet), Scrollen und Größenänderung schließen die Blase. */
function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open, ref, close])
}

interface BubbleProps {
  anchor: HTMLElement
  id: string
  /** Nur zum Lesen (HoverTip): lässt Zeiger durch. */
  passive?: boolean
  children: ReactNode
}

/** Unter dem Auslöser, mittig; passt es unten nicht mehr in den App-Rahmen, darüber. */
function Bubble({ anchor, id, passive, children }: BubbleProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const a = anchor.getBoundingClientRect()
    const frame = (anchor.closest('[data-shell]') ?? document.documentElement).getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = Math.min(Math.max(a.left + a.width / 2 - w / 2, frame.left + MARGIN), frame.right - MARGIN - w)
    const above = a.bottom + GAP + h > frame.bottom - MARGIN && a.top - GAP - h >= frame.top + MARGIN
    setPos({ left, top: above ? a.top - GAP - h : a.bottom + GAP, above })
  }, [anchor])

  return createPortal(
    <motion.div
      ref={ref}
      id={id}
      role="tooltip"
      className={`px-frame px-tip fixed z-[100] w-max max-w-[min(280px,calc(100vw-16px))] px-3 pt-2 pb-2.5 text-[14px] leading-snug font-medium text-paper [--px:2px] ${passive ? 'pointer-events-none' : ''}`}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      initial={{ opacity: 0, y: pos?.above ? 4 : -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.1 } }}
      transition={{ duration: 0.14 }}
    >
      {children}
    </motion.div>,
    document.body,
  )
}
