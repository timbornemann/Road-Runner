import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GitBranch, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import type { RouteStage, RouteVariant, Stop } from './shared'
import { NotebookBacklinks } from './NotebookNavigation'
import Markdown from './Markdown'
import StageManager, { type StageTarget } from './StageManager'
import { useQuickActions, type QuickAction } from './QuickActions'

interface Props {
  stage: RouteStage
  stages: RouteStage[]
  editor: StageTarget | null
  onEdit: (target: StageTarget | null) => void
  onMoveStage: (ids: number[]) => void
  sorting: boolean
  reload: () => Promise<void>
  notify: (message: string) => void
  count: number
  stops: Stop[]
  showAlternatives: boolean
  working: boolean
  onSwitch: (id: number) => void
  onSelect: (stop: Stop) => void
  onMove: (from: Stop, to: Stop, siblings: Stop[]) => void
  onAdd: (variantId: number | null) => void
  children: ReactNode
}

export default function RouteStageCard({
  stage,
  stages,
  editor,
  onEdit,
  onMoveStage,
  sorting,
  reload,
  notify,
  count,
  stops,
  showAlternatives,
  working,
  onSwitch,
  onSelect,
  onMove,
  onAdd,
  children,
}: Props) {
  const foldKey = 'rr.stage.folded.' + stage.trip_id + '.' + stage.id
  const editing = editor?.stage?.id === stage.id ? editor : null
  const [open, setOpen] = useState(() => Boolean(editing) || sessionStorage.getItem(foldKey) !== 'yes')
  const quick = useQuickActions()
  const position = stages.findIndex(entry => entry.id === stage.id)
  const canMoveUp = !working && position > 0
  const canMoveDown = !working && position < stages.length - 1
  function moveStage(step: number) {
    const ids = stages.map(entry => entry.id)
    ids.splice(position, 1)
    ids.splice(position + step, 0, stage.id)
    onMoveStage(ids)
  }
  function toggle() {
    if (open) sessionStorage.setItem(foldKey, 'yes')
    else sessionStorage.removeItem(foldKey)
    setOpen(!open)
  }
  const active = stage.variants.find((variant) => variant.id === stage.active_variant_id)
  const alternatives = stage.variants.filter((variant) => variant.id !== stage.active_variant_id)
  function editVariant(variant?: RouteVariant, deleting = false) {
    if (!open) toggle()
    onEdit({ type: 'variant', stage, variant, deleting })
  }
  const actions: QuickAction[] = [
    { label: 'Etappe bearbeiten', icon: Pencil, onClick: () => onEdit({ type: 'stage', stage }) },
    { label: 'Stopp hinzufügen', icon: MapPin, onClick: () => onAdd(stage.active_variant_id) },
    { label: 'Variante anlegen', icon: GitBranch, onClick: () => editVariant() },
    { label: 'Nach oben', icon: ArrowUp, disabled: !canMoveUp, onClick: () => moveStage(-1) },
    { label: 'Nach unten', icon: ArrowDown, disabled: !canMoveDown, onClick: () => moveStage(1) },
    { label: 'Etappe löschen', icon: Trash2, danger: true, onClick: () => onEdit({ type: 'stage', stage, deleting: true }) },
  ]
  function variantActions(variant: RouteVariant): QuickAction[] {
    return [
      { label: 'Variante bearbeiten', icon: Pencil, onClick: () => editVariant(variant) },
      { label: 'Stopp hinzufügen', icon: MapPin, onClick: () => onAdd(variant.id) },
      { label: 'Variante aktivieren', icon: GitBranch, disabled: working || active?.id === variant.id,
        onClick: () => onSwitch(variant.id) },
      { label: 'Variante löschen', icon: Trash2, danger: true, onClick: () => editVariant(variant, true) },
    ]
  }
  function editButton(item: RouteStage | RouteVariant) {
    const isVariant = 'stage_id' in item
    return (
      <button type="button" className="btn-icon" aria-label={item.name + ' bearbeiten'}
        title={isVariant ? 'Variante bearbeiten' : 'Etappe bearbeiten'} disabled={working}
        onClick={() => isVariant ? editVariant(item) : onEdit({ type: 'stage', stage })}>
        <Pencil size={15} />
      </button>
    )
  }
  return (
    <section className="rr-stage-block" id={'rr-stage-' + stage.id} aria-label={stage.name}>
      <div className="rr-stage-head" onContextMenu={event => quick.open(event, actions, stage.name)}>
        <h2>
          <button className="rr-stage-heading" aria-expanded={open} onClick={toggle}>
            {open ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
            <span>{stage.name}</span>
            <small>{count} {count === 1 ? 'Stopp' : 'Stopps'}</small>
          </button>
        </h2>
        {editButton(stage)}
        {quick.button(actions, stage.name)}
      </div>
      {quick.menu}
      {(sorting || editing?.type === 'stage') && stages.length > 1 && (
        <div className="rr-stage-position">
          <span>Etappe {position + 1} von {stages.length}</span>
          <button type="button" className="btn-icon" disabled={!canMoveUp} aria-label={stage.name + ' nach oben'}
            title="Etappe nach oben" onClick={() => moveStage(-1)}><ArrowUp size={16} /></button>
          <button type="button" className="btn-icon" disabled={!canMoveDown} aria-label={stage.name + ' nach unten'}
            title="Etappe nach unten" onClick={() => moveStage(1)}><ArrowDown size={16} /></button>
        </div>
      )}
      {editing && (
        <StageManager target={editing} tripId={stage.trip_id} reload={reload} notify={notify} onClose={() => onEdit(null)} />
      )}
      {open && (
        <div className="rr-stage-content">
          {stage.notes && editing?.type !== 'stage' && <Markdown text={stage.notes} className="rr-stage-notes" />}
          <NotebookBacklinks target={{kind: 'stage', id: stage.id}} />
          {active && (
            <div className="rr-variant-head" id={'rr-variant-' + active.id}
              onContextMenu={event => quick.open(event, variantActions(active), active.name)}>
              <label className="rr-active-variant">
                Aktive Variante
                <select
                  aria-label="Aktive Variante"
                  value={active.id}
                  disabled={working}
                  onChange={(event) => onSwitch(Number(event.target.value))}
                >
                  {stage.variants.map((variant) => (
                    <option key={variant.id} value={variant.id}>{variant.name}</option>
                  ))}
                </select>
              </label>
              {editButton(active)}
            </div>
          )}
          {active?.notes && <Markdown text={active.notes} className="rr-stage-notes" />}
          {active && <NotebookBacklinks target={{kind: 'variant', id: active.id}} />}
          {children}
          <div className="rr-stage-add">
            <button type="button" className="rr-text-action" onClick={() => onAdd(stage.active_variant_id)}>
              <Plus size={15} /> Stopp hinzufügen
            </button>
            <button type="button" className="rr-text-action" aria-label="Variante anlegen"
              onClick={() => editVariant()}><GitBranch size={15} /> Variante anlegen</button>
          </div>
          {showAlternatives && alternatives.length > 0 && (
            <details className="rr-alternatives">
              <summary>Weitere Varianten ({alternatives.length})</summary>
              {alternatives.map((variant) => (
                <div className="rr-alternative" key={variant.id} id={'rr-variant-' + variant.id}>
                  <div className="rr-variant-head" onContextMenu={event => quick.open(event, variantActions(variant), variant.name)}>
                    <strong>{variant.name}</strong>
                    <button className="rr-text-action" type="button" disabled={working}
                      aria-label={variant.name + ' aktivieren'} onClick={() => onSwitch(variant.id)}>Aktivieren</button>
                    {editButton(variant)}
                  </div>
                  {variant.notes && <Markdown text={variant.notes} className="rr-stage-notes" />}
                  <NotebookBacklinks target={{kind: 'variant', id: variant.id}} />
                  {stops
                    .filter((stop) => !stop.saved && stop.variant_id === variant.id)
                    .map((stop, index, siblings) => (
                      <div className="rr-alt-stop-row" key={stop.id}>
                        <button className="rr-alt-stop" onClick={() => onSelect(stop)}>
                          <MapPin size={13} /> {stop.title}
                          <ChevronRight size={13} />
                        </button>
                        {sorting && siblings.length > 1 && (
                          <>
                            <button
                              className="btn-icon"
                              disabled={working || index === 0}
                              aria-label={stop.title + ' nach oben'}
                              onClick={() => onMove(stop, siblings[index - 1], siblings)}
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              className="btn-icon"
                              disabled={working || index === siblings.length - 1}
                              aria-label={stop.title + ' nach unten'}
                              onClick={() => onMove(stop, siblings[index + 1], siblings)}
                            >
                              <ArrowDown size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  <button className="rr-text-action" onClick={() => onAdd(variant.id)}>
                    <Plus size={15} /> Stopp für {variant.name} hinzufügen
                  </button>
                </div>
              ))}
            </details>
          )}
        </div>
      )}
    </section>
  )
}
