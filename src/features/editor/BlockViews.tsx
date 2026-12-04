import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { addDays } from '@/domain/dates'
import { canDiscard, canStack } from '@/domain/editor'
import { stackStartDay } from '@/domain/engine'
import { checksToSolid, cleanRhythm, gapAfter, isDue, nextDue, plannedBlock, rhythmOn, sameRhythm } from '@/domain/rhythm'
import type { BlockVM, Habit, ID, ISODate, Rhythm } from '@/domain/types'
import { capitalize, comingDay, missedDay, relativeDay } from '@/features/news/news'
import { useToday } from '@/hooks/useToday'
import { useTowerVM } from '@/store/selectors'
import { sfx } from '@/store/sfx'
import { useAppStore } from '@/store/useAppStore'
import { ConfirmButton } from '@/ui/ConfirmButton'
import { Section, SettingRow } from '@/ui/controls'
import { PanelHeader } from '@/ui/PanelHeader'
import { PixelButton } from '@/ui/PixelButton'
import { BlockFields } from './BlockFields'
import { BlockPreview } from './BlockPreview'
import { draftFrom, draftRhythm, draftToInput, draftValid, emptyDraft, nextColor, plainTitle, rhythmLabel, type EditorRoute } from './blockDraft'

interface ViewProps {
  towerId: ID
  onNavigate: (route: EditorRoute) => void
  onClose: () => void
}

/**
 * Neuen Geister-Block stapeln. Die Formel nach James Clear macht den Auslöser sichtbar:
 * „Nach [oberster Block] werde ich [neue Gewohnheit].“
 */
export function NewBlockView({ towerId, first, onNavigate, onClose }: ViewProps & { first?: boolean }) {
  const today = useToday()
  const vm = useTowerVM(towerId, today)
  const s = useAppStore(useShallow((st) => ({ towers: st.towers, habits: st.habits, rules: st.rules })))
  const stackBlock = useAppStore((st) => st.stackBlock)
  const showToast = useAppStore((st) => st.showToast)
  const [draft, setDraft] = useState(() => emptyDraft(nextColor(vm?.blocks.map((b) => b.color) ?? [])))
  const cue = vm?.blocks.at(-1)
  if (!vm || !cue) return null

  const { formationDays } = s.rules
  const valid = draftValid(draft) && canStack(s, towerId)
  const start = stackStartDay(s, towerId, today)
  const plan = rhythmPlan(draftRhythm(draft), start, formationDays)
  const back = () => onNavigate({ kind: 'tower', towerId })
  const submit = () => {
    if (!valid || !stackBlock(towerId, draftToInput(draft), today)) return
    sfx('land')
    const name = draft.title.trim()
    if (plan?.first) showToast(`${name} gestapelt – erster Termin ${comingDay(plan.first, today)}, nach ${plan.checks} Häkchen ist er fest.`)
    else showToast(`${name} gestapelt – ${start > today ? 'ab morgen zählt jeder Tag, ' : ''}in ${formationDays} Tagen ist er fest.`)
    onClose()
  }

  return (
    <>
      <PanelHeader
        title={first ? 'Erste Gewohnheit stapeln' : 'Block stapeln'}
        subtitle={first ? `${vm.name} steht. Was machst du direkt nach deinem Anker?` : vm.name}
        onBack={first ? undefined : back}
        onClose={onClose}
      />
      <div className="mt-4 grid gap-4">
        <p className="text-[17px] leading-snug">
          Nach <strong className="font-semibold">„{plainTitle(cue.title)}“</strong> werde ich …
        </p>
        <BlockPreview
          block={{
            id: 'preview',
            title: draft.title.trim() || 'Neue Gewohnheit',
            color: draft.color,
            visual: 'forming',
            level: 1,
            doneToday: false,
            stones: 0,
            formationTarget: formationDays,
            ...(plan && { stonesPerCheck: plan.perCheck[0] }),
          }}
        />
        <BlockFields
          draft={draft}
          onChange={setDraft}
          title={{ label: 'Neue Gewohnheit', placeholder: 'z. B. 10 Min. lesen' }}
          rhythm={{ hint: plan === undefined ? 'Wähle mindestens einen Tag.' : plan?.first ? `Erster Termin ${comingDay(plan.first, today)}.` : undefined }}
          onSubmit={submit}
        />
        <p className="text-[13px] leading-snug text-ink-soft">
          {plan ? (
            <>
              Neue Blöcke starten als Geist. An Ruhetagen zählt er nicht und lässt sich nicht abhaken. Jedes Häkchen bringt so viele Würfel, wie Tage bis zum nächsten
              Termin vergehen (hier {plan.perCheck.join(' bzw. ')}) – nach {plan.checks} Häkchen ist der Block fest. Einen Termin verpassen ist okay – zwei
              hintereinander nicht.
            </>
          ) : (
            <>
              Neue Blöcke starten als Geist. Jeder erledigte Tag bringt einen Würfel, bis der Geist voll ist. Am {formationDays}. erledigten Tag wird der Block fest.
              Einen Tag verpassen ist okay – zweimal hintereinander nicht.
            </>
          )}
        </p>
        <PixelButton variant="go" disabled={!valid} onClick={submit} className="h-12 text-[17px] font-semibold text-paper">
          Stapeln
        </PixelButton>
        {first && (
          <PixelButton onClick={onClose} className="h-11 text-[16px] font-semibold">
            Später
          </PixelButton>
        )}
      </div>
    </>
  )
}

/**
 * Block bearbeiten: Farbe und Aktion. Der Titel bleibt fest – eine andere Gewohnheit ist ein neuer Block.
 * Darunter Abbauen (→ Schutthaufen) bzw. spurlos löschen.
 */
export function EditBlockView({ towerId, habitId, onNavigate, onClose }: ViewProps & { habitId: ID }) {
  const today = useToday()
  const vm = useTowerVM(towerId, today)
  const habit = useAppStore((st) => st.habits[habitId])
  const events = useAppStore((st) => st.events)
  const formationDays = useAppStore((st) => st.rules.formationDays)
  const actions = useAppStore(
    useShallow((st) => ({ updateBlock: st.updateBlock, removeBlock: st.removeBlock, discardBlock: st.discardBlock, showToast: st.showToast })),
  )
  const [draft, setDraft] = useState(() => (habit ? draftFrom(habit, today) : emptyDraft('slate')))
  const block = vm?.blocks.find((b) => b.id === habitId)
  if (!habit || !block) return null

  const back = () => onNavigate({ kind: 'tower', towerId })
  const { color, action } = draftToInput(draft)
  const isAnchor = habit.role === 'anchor'
  // Der Anker bleibt täglich; ein Rhythmus ohne Wochentag ist ungültig.
  const rhythm = isAnchor ? null : cleanRhythm(draftRhythm(draft))
  const rhythmChanged = rhythm !== null && !sameRhythm(rhythm, rhythmOn(habit, today))
  const changed = color !== habit.color || JSON.stringify(action) !== JSON.stringify(habit.action) || rhythmChanged
  const valid = changed && (isAnchor || rhythm !== null)
  const title = plainTitle(habit.title)
  const discardable = canDiscard({ habits: { [habitId]: habit }, events }, habitId, today)

  const save = () => {
    if (!valid || !actions.updateBlock(habitId, { color, action, ...(rhythmChanged && { rhythm }) }, today)) return
    actions.showToast(rhythmChanged ? `Gespeichert – ab heute: ${rhythmLabel(rhythm)}.` : 'Gespeichert.')
    back()
  }

  const rhythmHint =
    rhythm === null
      ? 'Wähle mindestens einen Tag.'
      : rhythmChanged
        ? block.visual === 'forming'
          ? 'Gilt ab heute. Die Würfel bleiben, ein Wackeln zählt ab heute neu.'
          : 'Gilt ab heute. Ein Bröckeln zählt ab heute neu.'
        : undefined

  return (
    <>
      <PanelHeader title={title} subtitle={blockStatus(block, habit, today, formationDays)} onBack={back} onClose={onClose} />
      <div className="mt-4 grid gap-4">
        <BlockPreview
          block={{ ...block, color: draft.color, level: isAnchor ? 0 : 1, visual: block.visual === 'crumbling' ? 'solid' : block.visual }}
        />
        <BlockFields draft={draft} onChange={setDraft} rhythm={isAnchor ? undefined : { hint: rhythmHint }} onSubmit={save} />
        <PixelButton variant="go" disabled={!valid} onClick={save} className="h-12 text-[17px] font-semibold text-paper">
          Speichern
        </PixelButton>
      </div>

      <Section title="Entfernen">
        {isAnchor ? (
          <p className="text-[14px] leading-snug text-ink-soft">Der Anker trägt den Turm und bleibt immer stehen. Um ihn loszuwerden, lösche den ganzen Turm.</p>
        ) : discardable ? (
          <SettingRow label="Löschen" hint="Heute gestapelt – verschwindet spurlos, ohne Schutthaufen. Praktisch bei einem Tippfehler: löschen und neu stapeln.">
            <ConfirmButton
              danger
              onConfirm={() => {
                actions.discardBlock(habitId, today)
                actions.showToast(`${title} gelöscht.`)
                back()
              }}
            >
              Löschen
            </ConfirmButton>
          </SettingRow>
        ) : (
          <SettingRow
            label="Abbauen"
            hint={
              block.visual === 'forming'
                ? 'Kommt auf den Schutthaufen. Von dort kannst du ihn neu stapeln – dann sammelt er seine Würfel von vorn.'
                : 'Kommt auf den Schutthaufen. Von dort kannst du ihn neu stapeln – als früher fester Block startet er mit Bonus-Würfeln.'
            }
          >
            <ConfirmButton
              danger
              onConfirm={() => {
                actions.removeBlock(habitId, today)
                actions.showToast(`${title} liegt auf dem Schutthaufen.`)
                back()
              }}
            >
              Abbauen
            </ConfirmButton>
          </SettingRow>
        )}
      </Section>
    </>
  )
}

/**
 * Rhythmus eines neuen Blocks fürs Formular: erster Termin, Würfel je Häkchen (alle Werte einer Woche, z. B. 3 und 4)
 * und Häkchen bis fest. null: täglich, undefined: ungültig (Wochentage ohne Tag).
 */
function rhythmPlan(draft: Rhythm, start: ISODate, formationDays: number) {
  const rhythm = cleanRhythm(draft)
  if (!rhythm) return undefined
  if (rhythm.kind === 'daily') return null
  const h = plannedBlock(rhythm, start)
  const first = nextDue(h, start)
  const week = Array.from({ length: 7 }, (_, k) => addDays(first ?? start, k)).filter((d) => isDue(h, d))
  return {
    first,
    perCheck: [...new Set(week.map((d) => gapAfter(h, d)))],
    checks: checksToSolid(h, start, 0, formationDays),
  }
}

/** Untertitel: Zustand des Blocks in einem Satz – mit Rhythmus samt Ruhetag und nächstem Termin. */
function blockStatus(block: BlockVM, habit: Habit, today: ISODate, formationDays: number): string {
  const next = block.nextDue ? comingDay(block.nextDue, today) : 'heute'
  const rhythmic = block.nextDue !== undefined || block.prevDue !== undefined
  switch (block.visual) {
    case 'anchor':
      return 'Anker – bricht nie und zerfällt nie.'
    case 'forming':
      if (block.upcoming) {
        return rhythmic
          ? `Geist · startet morgen, erster Termin ${next} (${block.stones} von ${formationDays})`
          : `Geist · startet morgen – ab dann zählt jeder Tag (${block.stones} von ${formationDays})`
      }
      if (block.wobbling) {
        return `Wackelt – ${missedDay(block.prevDue, today)} verpasst, ${block.rest ? next : 'heute'} erledigen! (${rhythmic ? '' : 'Tag '}${block.stones} von ${formationDays})`
      }
      if (block.rest) return `Geist · Ruhetag, wieder ${next} dran (${block.stones} von ${formationDays})`
      return rhythmic
        ? `Geist · ${block.stones} von ${formationDays} · +${block.stonesPerCheck ?? 1} je Häkchen`
        : `Geist · Tag ${block.stones} von ${formationDays}`
    case 'crumbling':
      if (!rhythmic) {
        return `Bröckelt – ${block.skips} Tage in Folge nicht erledigt. ${block.fallIn === 1 ? 'Fehlt er heute, fällt er morgen ab.' : 'Erledige ihn heute, dann steht er wieder.'}`
      }
      return `Bröckelt – ${block.skips}× in Folge verpasst. ${
        !block.rest && block.fallIn === 1 ? 'Fehlt er heute, fällt er morgen ab.' : `${capitalize(next)} erledigen, dann steht er wieder.`
      }`
    case 'solid':
      if (block.skips) return `Zuletzt nicht erledigt – fehlt er ${block.rest ? next : 'heute'} wieder, bröckelt er.`
      if (block.rest) return `Ruhetag – wieder ${next} dran.`
      return habit.formation?.solidifiedOn ? `Verfestigt ${relativeDay(habit.formation.solidifiedOn, today)}` : 'Verfestigt'
  }
}
