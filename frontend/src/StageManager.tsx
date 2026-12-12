import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Check, GitBranch, Layers3, Trash2 } from 'lucide-react'
import { api, type RouteStage, type RouteVariant } from './shared'
import './stage-editor.css'

export type StageTarget = { deleting?: boolean } & (
  | { type: 'stage'; stage?: RouteStage; variant?: never }
  | { type: 'variant'; stage: RouteStage; variant?: RouteVariant }
)

// Filtering the itinerary moves the same editor between its card and the list header.
// Only retain its draft for the lifetime of that specific editing session.
const drafts = new WeakMap<StageTarget, { name: string; notes: string }>()

interface Props {
  target: StageTarget
  tripId: number
  reload: () => Promise<void>
  notify: (message: string) => void
  onClose: () => void
}

function deletionInfo({ stage, variant }: StageTarget) {
  if (!variant) {
    return 'Die Stopps der aktiven Route bleiben unter „Ohne Etappe“ eingeplant. Orte aus anderen Varianten bleiben auf der Ortekarte.'
  }
  if (stage?.active_variant_id !== variant.id) {
    return 'Die Stopps dieser Variante entfallen. Die Orte bleiben auf der Ortekarte.'
  }
  const next = stage.variants.find(item => item.id !== variant.id)
  return 'Die Stopps bleiben in der Etappe für alle Varianten erhalten.' +
    (next ? ' „' + next.name + '“ wird aktiv.' : '')
}

export default function StageManager(props: Props) {
  const { type, stage, variant, deleting } = props.target
  return <StageForm key={[type, stage?.id, variant?.id, !!deleting].join('-')} {...props} />
}

function StageForm({ target, tripId, reload, notify, onClose }: Props) {
  const { stage, variant } = target
  const isStage = target.type === 'stage'
  const item = isStage ? stage : variant
  const entity = isStage ? 'Etappe' : 'Variante'
  const title = entity + (item ? ' bearbeiten' : ' anlegen')
  const [name, setName] = useState(() => drafts.get(target)?.name ?? item?.name ?? '')
  const [notes, setNotes] = useState(() => drafts.get(target)?.notes ?? item?.notes ?? '')
  const [deleting, setDeleting] = useState(Boolean(item && target.deleting))
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const saving = useRef(false)

  useLayoutEffect(() => {
    drafts.set(target, { name, notes })
  }, [target, name, notes])

  useLayoutEffect(() => {
    const opener = document.activeElement
    const root = panel.current
    return () => {
      if (opener instanceof HTMLButtonElement && opener.isConnected && root?.contains(document.activeElement)) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [])

  useLayoutEffect(() => {
    const root = panel.current
    if (!root || document.activeElement?.closest('.rr-view-options')) return
    root.querySelector<HTMLElement>(deleting ? 'button' : 'input')?.focus({ preventScroll: true })
    root.scrollIntoView({ block: 'nearest' })
  }, [deleting])

  function cancel() {
    if (saving.current) return
    if (deleting && !target.deleting) {
      setError('')
      setDeleting(false)
    } else {
      onClose()
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving.current || (!deleting && !name.trim())) return
    const base = '/api/trips/' + tripId + '/stages'
    const collection = isStage ? base : base + '/' + target.stage.id + '/variants'
    const path = item ? collection + '/' + item.id : collection
    saving.current = true
    setWorking(true)
    setError('')
    try {
      const result = deleting
        ? await api<void>(path, 'DELETE')
        : await api<{ id: number }>(path, item ? 'PATCH' : 'POST', { name: name.trim(), notes })
      await reload()
      notify(entity + (deleting ? ' gelöscht.' : item ? ' gespeichert.' : ' angelegt.'))
      onClose()
      // A new stage appears at the end of the itinerary, an alternative inside a disclosure.
      if (result && !item) {
        requestAnimationFrame(() => {
          const row = document.getElementById('rr-' + target.type + '-' + result.id)
          const details = row?.closest('details')
          if (details) details.open = true
          row?.scrollIntoView({ block: 'nearest' })
          row?.querySelector<HTMLElement>('button,select')?.focus({ preventScroll: true })
        })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Änderung fehlgeschlagen.')
    } finally {
      saving.current = false
      setWorking(false)
    }
  }

  return (
    <div className="rr-stage-editor" ref={panel} onKeyDown={event => {
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }}>
      <form aria-label={deleting ? entity + ' löschen' : title} onSubmit={submit} aria-busy={working}>
        {deleting ? (
          <>
            <h3>„{item?.name}“ löschen?</h3>
            <p>{deletionInfo(target)}</p>
          </>
        ) : (
          <>
            <h3>{isStage ? <Layers3 size={16} /> : <GitBranch size={16} />} {title}</h3>
            {!isStage && !item && (
              <p>{stage?.active_variant_id
                ? 'Die aktive Route bleibt ausgewählt. Deine Alternative findest du unter „Weitere Varianten“.'
                : 'Die erste Variante wird aktiv. Bisherige Stopps gelten für alle Varianten.'}</p>
            )}
            <label className="field">
              Name
              <input required maxLength={250} value={name} onChange={event => setName(event.target.value)}
                placeholder={isStage ? 'z. B. Lofoten' : 'z. B. Küstenroute'} />
            </label>
            <label className="field">
              Notizen (Markdown)
              <textarea aria-label="Notizen (Markdown)" rows={3} maxLength={16000} value={notes} placeholder="Optional"
                onChange={event => setNotes(event.target.value)}
                onKeyDown={event => {
                  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }} />
            </label>
          </>
        )}
        {error && <p className="rr-error" role="alert">{error}</p>}
        <div className="rr-stage-editor-actions">
          {item && !deleting && (
            <button type="button" className="btn-icon text-danger" aria-label={item.name + ' löschen'}
              title={entity + ' löschen'} disabled={working} onClick={() => {
                setError('')
                setDeleting(true)
              }}>
              <Trash2 size={16} />
            </button>
          )}
          <button type="button" className="btn btn-secondary" disabled={working} onClick={cancel}>Abbrechen</button>
          <button type="submit" className={deleting ? 'btn btn-danger' : 'btn btn-primary'}
            aria-label={entity + (deleting ? ' löschen' : ' speichern')} disabled={working || (!deleting && !name.trim())}>
            {deleting ? entity + ' löschen' : <><Check size={15} /> Speichern</>}
          </button>
        </div>
      </form>
    </div>
  )
}
