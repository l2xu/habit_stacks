import type { ReactNode } from 'react'
import { INTERVAL_MAX, INTERVAL_MIN, weekdayOf } from '@/domain/rhythm'
import type { Weekday } from '@/domain/types'
import { useToday } from '@/hooks/useToday'
import { FieldLabel, Segmented, Stepper, TextField } from '@/ui/controls'
import { PixelIcon } from '@/ui/PixelIcon'
import { CHECK, HOURGLASS } from '@/ui/sprites'
import { ColorPicker } from './ColorPicker'
import { stepMinutes, TIMER_MINUTES, TITLE_MAX, WEEKDAY_SHORT, type BlockDraft } from './blockDraft'

interface BlockFieldsProps {
  draft: BlockDraft
  onChange: (draft: BlockDraft) => void
  /** Ohne Titelfeld: bestehende Blöcke werden nicht umbenannt. `tip` erklärt das Feld hinter einem ⓘ. */
  title?: { label: string; placeholder: string; tip?: ReactNode }
  /** Rhythmus-Auswahl – nur gestapelte Blöcke; der Anker bleibt täglich. `tip` hinter dem ⓘ, `note` sichtbar darunter. */
  rhythm?: { tip?: ReactNode; note?: ReactNode }
  onSubmit: () => void
}

/** Icons in currentColor – die gewählte Taste ist dunkel. */
const KINDS = [
  {
    value: 'check',
    label: (
      <span className="flex items-center justify-center gap-2">
        <PixelIcon sprite={CHECK} px={1.5} colors={{ X: 'currentColor' }} />
        Abhaken
      </span>
    ),
  },
  {
    value: 'timer',
    label: (
      <span className="flex items-center justify-center gap-2">
        <PixelIcon sprite={HOURGLASS} px={1.5} colors={{ X: 'currentColor' }} />
        Timer
      </span>
    ),
  },
] as const

const RHYTHMS = [
  { value: 'daily', label: 'Täglich' },
  { value: 'weekdays', label: 'Wochentage' },
  { value: 'interval', label: 'Alle x Tage' },
] as const

const WEEKDAYS = WEEKDAY_SHORT.map((label, day) => ({ day: day as Weekday, label }))

/** Titel (nur beim Anlegen), Farbe, Fokus-Aktion und Rhythmus eines Blocks – für Anker, neue und bestehende Blöcke. */
export function BlockFields({ draft, onChange, title, rhythm, onSubmit }: BlockFieldsProps) {
  const today = useToday()
  const set = (patch: Partial<BlockDraft>) => onChange({ ...draft, ...patch })
  const toggleDay = (day: Weekday) =>
    set({ days: draft.days.includes(day) ? draft.days.filter((d) => d !== day) : [...draft.days, day].toSorted((a, b) => a - b) })

  return (
    <div className="grid gap-4">
      {title && (
        <TextField
          label={title.label}
          tip={title.tip}
          value={draft.title}
          onChange={(t) => set({ title: t })}
          placeholder={title.placeholder}
          maxLength={TITLE_MAX}
          onEnter={onSubmit}
        />
      )}
      <div>
        <FieldLabel>Farbe</FieldLabel>
        <ColorPicker value={draft.color} onChange={(color) => set({ color })} />
      </div>
      <div>
        <FieldLabel>Im Fokus-Modus</FieldLabel>
        <div className="mt-1.5 flex items-center gap-2">
          <Segmented label="Art der Aufgabe" value={draft.kind} options={KINDS} onChange={(kind) => set({ kind })} className="flex-1" />
          {draft.kind === 'timer' && (
            <Stepper
              label="Timer-Dauer"
              value={`${draft.minutes} Min.`}
              canDec={draft.minutes > TIMER_MINUTES[0]}
              canInc={draft.minutes < TIMER_MINUTES.at(-1)!}
              onDec={() => set({ minutes: stepMinutes(draft.minutes, -1) })}
              onInc={() => set({ minutes: stepMinutes(draft.minutes, 1) })}
            />
          )}
        </div>
      </div>
      {rhythm && (
        <div>
          <FieldLabel tip={rhythm.tip}>Rhythmus</FieldLabel>
          <Segmented
            label="Rhythmus"
            value={draft.rhythm}
            options={RHYTHMS}
            // Wochentage ohne Auswahl: der heutige ist vorgewählt.
            onChange={(r) => set({ rhythm: r, days: r === 'weekdays' && draft.days.length === 0 ? [weekdayOf(today)] : draft.days })}
            className="mt-1.5"
          />
          {draft.rhythm === 'weekdays' && (
            <div role="group" aria-label="Wochentage" className="mt-2 flex gap-1">
              {WEEKDAYS.map(({ day, label }) => {
                const on = draft.days.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleDay(day)}
                    className={`px-frame px-button h-11 min-w-0 flex-1 text-[15px] font-semibold ${on ? 'px-tab text-paper' : ''}`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          )}
          {draft.rhythm === 'interval' && (
            <div className="mt-2 flex justify-center">
              <Stepper
                label="Abstand in Tagen"
                value={`alle ${draft.every} Tage`}
                canDec={draft.every > INTERVAL_MIN}
                canInc={draft.every < INTERVAL_MAX}
                onDec={() => set({ every: Math.max(INTERVAL_MIN, draft.every - 1) })}
                onInc={() => set({ every: Math.min(INTERVAL_MAX, draft.every + 1) })}
              />
            </div>
          )}
          {rhythm.note && <p className="mt-1.5 text-[13px] leading-snug text-ink-soft">{rhythm.note}</p>}
        </div>
      )}
    </div>
  )
}
