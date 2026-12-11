import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { canMoveBlock, canStack, formingBlocks } from '@/domain/editor'
import { rhythmOn } from '@/domain/rhythm'
import type { BlockVM, Habit, ID, ISODate, TowerVM } from '@/domain/types'
import { pausedLabel } from '@/features/news/news'
import { TowerNotifySection } from '@/features/notify/TowerNotifySection'
import { BlockThumb } from '@/features/world/BlockThumb'
import { useToday } from '@/hooks/useToday'
import { useTowerVM } from '@/store/selectors'
import { useAppStore } from '@/store/useAppStore'
import { ConfirmButton } from '@/ui/ConfirmButton'
import { FieldLabel, Section, SettingRow, TextField } from '@/ui/controls'
import { IconButton } from '@/ui/IconButton'
import { PanelHeader } from '@/ui/PanelHeader'
import { PixelButton } from '@/ui/PixelButton'
import { PixelIcon } from '@/ui/PixelIcon'
import { ARROW, CALENDAR, HOURGLASS, LOCK, PAUSE, PLAY, PLUS, RUBBLE, TRASH, type PixelSprite } from '@/ui/sprites'
import { Tip } from '@/ui/Tip'
import { dueShort, plainTitle, rhythmLabel, TOWER_NAME_MAX, type EditorRoute } from './blockDraft'

interface TowerViewProps {
  towerId: ID
  onNavigate: (route: EditorRoute) => void
  onClose: () => void
}

/**
 * Übersicht eines Turms: Name, Blöcke (oben → unten), Stapeln, Position, Schutthaufen, Pausieren, Löschen.
 * Pausiert ist alles gesperrt – dann gibt es nur die Blöcke zum Ansehen und „Fortsetzen“.
 */
export function TowerView({ towerId, onNavigate, onClose }: TowerViewProps) {
  const today = useToday()
  const liveVm = useTowerVM(towerId, today)
  const liveS = useAppStore(useShallow((st) => ({ towers: st.towers, towerOrder: st.towerOrder, habits: st.habits, rules: st.rules })))
  const actions = useAppStore(
    useShallow((st) => ({
      renameTower: st.renameTower,
      moveTower: st.moveTower,
      moveBlock: st.moveBlock,
      deleteTower: st.deleteTower,
      pauseTower: st.pauseTower,
      resumeTower: st.resumeTower,
      showToast: st.showToast,
    })),
  )
  // Nach dem Löschen bleibt der letzte Stand stehen, solange das Sheet ausfährt.
  const [deleted, setDeleted] = useState<{ vm: TowerVM; s: typeof liveS } | null>(null)
  const vm = deleted?.vm ?? liveVm
  const s = deleted?.s ?? liveS
  const [name, setName] = useState(() => vm?.name ?? '')
  if (!vm) return null

  if (vm.pausedSince) {
    return (
      <PausedTowerView
        vm={vm}
        habits={s.habits}
        today={today}
        onResume={() => {
          actions.resumeTower(towerId, today)
          actions.showToast(`${vm.name} läuft wieder – ab heute zählt jeder Tag.`)
        }}
        onClose={onClose}
      />
    )
  }

  const ghost = formingBlocks(s, towerId)[0]
  const stackable = canStack(s, towerId)
  const position = s.towerOrder.indexOf(towerId)
  // Pfeile nur, wenn es überhaupt etwas zu tauschen gibt (mindestens zwei Blöcke über dem Anker).
  const sortable = vm.blocks.filter((b) => b.visual !== 'anchor').length > 1

  return (
    <>
      <PanelHeader title={vm.name} onClose={onClose} />

      <div className="mt-4">
        <TextField
          label="Name"
          value={name}
          onChange={(v) => {
            setName(v)
            actions.renameTower(towerId, v)
          }}
          onBlur={() => setName(vm.name)}
          maxLength={TOWER_NAME_MAX}
        />
      </div>

      <div className="mt-4">
        <FieldLabel>Blöcke · {vm.blocks.length}</FieldLabel>
        {stackable ? (
          <PixelButton
            variant="go"
            onClick={() => onNavigate({ kind: 'new-block', towerId })}
            className="mt-1.5 h-12 w-full gap-2 text-[16px] font-semibold text-paper"
          >
            <PixelIcon sprite={PLUS} px={1.5} colors={{ X: '#f4f2e8' }} />
            Block stapeln
          </PixelButton>
        ) : (
          ghost && (
            <p className="px-frame px-gold mt-1.5 flex items-center gap-2.5 py-2 pr-2 pl-3 text-[14px] leading-snug">
              <PixelIcon sprite={HOURGLASS} px={1.5} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">„{plainTitle(ghost.title)}“ verfestigt sich</span>
              <Tip
                label="Warum kann ich nichts stapeln?"
                content="Erst wenn der Geist fest ist, passt der nächste Block drauf – immer eine neue Gewohnheit nach der anderen."
              />
            </p>
          )
        )}
        <ol className="mt-2 grid gap-1.5">
          {vm.blocks.toReversed().map((b) => {
            const habit = s.habits[b.id]
            if (!habit) return null
            return (
              <BlockRow
                key={b.id}
                block={b}
                habit={habit}
                sortable={sortable && b.visual !== 'anchor'}
                canUp={canMoveBlock(s, b.id, 1)}
                canDown={canMoveBlock(s, b.id, -1)}
                onMove={(dir) => actions.moveBlock(b.id, dir)}
                onOpen={() => onNavigate({ kind: 'edit-block', towerId, habitId: b.id })}
              />
            )
          })}
        </ol>
      </div>

      <button
        type="button"
        onClick={() => onNavigate({ kind: 'rubble', towerId })}
        aria-label={`Schutthaufen: ${vm.lost.length === 0 ? 'leer' : `${vm.lost.length} ${vm.lost.length === 1 ? 'Block' : 'Blöcke'}`}`}
        className="px-frame px-button mt-4 flex w-full items-center gap-3 py-2.5 pr-3 pl-3.5 text-left"
      >
        <PixelIcon sprite={RUBBLE} px={2.5} />
        <span className="min-w-0 flex-1 text-[16px] leading-tight font-semibold">Schutthaufen</span>
        <span className={`font-micro text-[14px] leading-none tabular-nums ${vm.lost.length === 0 ? 'text-ink-soft' : ''}`}>{vm.lost.length}</span>
        <PixelIcon sprite={ARROW} px={2} className="rotate-90" />
      </button>

      <TowerNotifySection towerId={towerId} />

      <Section title="Turm">
        {s.towerOrder.length > 1 && (
          <SettingRow label="Platz auf der Insel">
            <div className="flex items-center gap-1.5">
              <IconButton
                icon={ARROW}
                iconClassName="-rotate-90"
                label="Nach links"
                disabled={position === 0}
                onClick={() => actions.moveTower(towerId, -1)}
              />
              <span className="min-w-9 text-center font-micro text-[12px] leading-none tabular-nums" aria-label={`Platz ${position + 1} von ${s.towerOrder.length}`}>
                {position + 1}/{s.towerOrder.length}
              </span>
              <IconButton
                icon={ARROW}
                iconClassName="rotate-90"
                label="Nach rechts"
                disabled={position === s.towerOrder.length - 1}
                onClick={() => actions.moveTower(towerId, 1)}
              />
            </div>
          </SettingRow>
        )}
        <SettingRow label="Pausieren" hint="Für Urlaub und Co.: Der Turm ruht mit Schloss auf der Insel, nichts geht verloren. Bis zum Fortsetzen ist er gesperrt.">
          <IconButton
            icon={PAUSE}
            label={`${vm.name} pausieren`}
            tip="Pausieren"
            onClick={() => {
              actions.pauseTower(towerId, today)
              actions.showToast(`${vm.name} ist pausiert.`)
            }}
          />
        </SettingRow>
        <SettingRow label="Turm löschen" hint="Mit allen Blöcken, dem Schutthaufen und der Historie. Lässt sich nicht rückgängig machen.">
          <ConfirmButton
            danger
            icon={TRASH}
            label={`${vm.name} löschen`}
            disabled={!!deleted}
            onConfirm={() => {
              setDeleted({ vm, s })
              actions.deleteTower(towerId)
              actions.showToast(`${vm.name} gelöscht.`)
              onClose()
            }}
          />
        </SettingRow>
      </Section>
    </>
  )
}

interface PausedTowerViewProps {
  vm: TowerVM
  habits: Record<ID, Habit>
  today: ISODate
  onResume: () => void
  onClose: () => void
}

/** Pausierter Turm: Schloss, Blöcke nur zum Ansehen, „Fortsetzen“ ist die einzige Aktion. */
function PausedTowerView({ vm, habits, today, onResume, onClose }: PausedTowerViewProps) {
  return (
    <>
      <PanelHeader title={vm.name} onClose={onClose} />

      <div className="px-frame mt-4 flex items-center gap-3 py-2.5 pr-3 pl-3.5">
        <PixelIcon sprite={LOCK} px={2.5} className="shrink-0" />
        <p className="min-w-0 flex-1 text-[15px] leading-snug font-semibold">{vm.pausedSince ? pausedLabel(vm.pausedSince, today) : 'Pausiert'}</p>
        <Tip content="Nichts bröckelt, nichts bricht weg. Bearbeiten und Abhaken gehen erst wieder nach dem Fortsetzen." label="Info: Pausiert" />
      </div>
      <PixelButton variant="go" onClick={onResume} className="mt-2 h-12 w-full gap-2 text-[17px] font-semibold text-paper">
        <PixelIcon sprite={PLAY} px={2} />
        Fortsetzen
      </PixelButton>

      <div className="mt-4">
        <FieldLabel>Blöcke · {vm.blocks.length}</FieldLabel>
        <ol className="mt-1.5 grid gap-1.5">
          {vm.blocks.toReversed().map((b) => {
            const habit = habits[b.id]
            return habit ? <BlockRow key={b.id} block={b} habit={habit} sortable={false} canUp={false} canDown={false} /> : null
          })}
        </ol>
      </div>
    </>
  )
}

/** Kurzer Zustand: „Anker“, „Geist · 17/28“, „Bröckelt · 2×“ … – rot, wenn etwas verloren gehen kann. */
function blockState(b: BlockVM): { text: string; warn?: boolean } {
  switch (b.visual) {
    case 'anchor':
      return { text: 'Anker' }
    case 'forming':
      if (b.upcoming) return { text: 'Geist · ab morgen' }
      return b.wobbling ? { text: `Wackelt · ${b.stones}/${b.formationTarget}`, warn: true } : { text: `Geist · ${b.stones}/${b.formationTarget}` }
    case 'crumbling':
      return { text: `Bröckelt · ${b.skips}×`, warn: true }
    case 'solid':
      return { text: b.skips ? `Fest · ${b.skips}× verpasst` : 'Fest' }
  }
}

/** Zusätze mit Icon: Timer-Dauer und Rhythmus bzw. Ruhetag. „Abhaken“ und „täglich“ sind der Normalfall und fehlen. */
function blockExtras(b: BlockVM, habit: Habit, today: ISODate): { icon: PixelSprite; text: string }[] {
  const extras: { icon: PixelSprite; text: string }[] = []
  if (habit.action.kind === 'timer') extras.push({ icon: HOURGLASS, text: `${Math.round(habit.action.durationSec / 60)} Min.` })
  if (b.rest && b.nextDue) extras.push({ icon: CALENDAR, text: `Ruhetag bis ${dueShort(b.nextDue, today)}` })
  else if (b.nextDue !== undefined || b.prevDue !== undefined) extras.push({ icon: CALENDAR, text: rhythmLabel(rhythmOn(habit, b.nextDue ?? today)) })
  return extras
}

interface BlockRowProps {
  block: BlockVM
  habit: Habit
  sortable: boolean
  canUp: boolean
  canDown: boolean
  onMove?: (dir: 1 | -1) => void
  /** Fehlt bei einem pausierten Turm: Die Zeile ist dann nur zum Ansehen. */
  onOpen?: () => void
}

function BlockRow({ block, habit, sortable, canUp, canDown, onMove, onOpen }: BlockRowProps) {
  const today = useToday()
  const title = plainTitle(block.title)
  const state = blockState(block)
  const content = (
    <>
      <BlockThumb color={block.color} size={36} className={block.visual === 'forming' ? 'opacity-55' : ''} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] leading-tight font-semibold">{title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-2.5 text-[13px] leading-tight text-ink-soft">
          <span className={`shrink-0 ${state.warn ? 'font-semibold text-brick' : ''}`}>{state.text}</span>
          {blockExtras(block, habit, today).map((x) => (
            <span key={x.text} className="flex min-w-0 items-center gap-1">
              <PixelIcon sprite={x.icon} px={1} colors={{ X: '#5f695d' }} className="shrink-0" />
              <span className="truncate">{x.text}</span>
            </span>
          ))}
        </span>
      </span>
    </>
  )

  return (
    <li className="px-frame flex items-center gap-1.5 py-1 pr-1.5 pl-2">
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-label={`${title} bearbeiten`} className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left">
          {content}
        </button>
      ) : (
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5">{content}</div>
      )}
      {sortable && (
        <>
          <IconButton icon={ARROW} px={1.5} label={`${title} nach oben`} tip="Nach oben" disabled={!canUp} onClick={() => onMove?.(1)} className="size-10" />
          <IconButton
            icon={ARROW}
            px={1.5}
            iconClassName="rotate-180"
            label={`${title} nach unten`}
            tip="Nach unten"
            disabled={!canDown}
            onClick={() => onMove?.(-1)}
            className="size-10"
          />
        </>
      )}
    </li>
  )
}
