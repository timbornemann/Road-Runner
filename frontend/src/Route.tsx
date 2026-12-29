import { useMemo, useState, type DragEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BedDouble,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  ExternalLink,
  Flag,
  GripVertical,
  Layers3,
  List,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import {
  activeRoute,
  api,
  dateLabel,
  Modal,
  navUrl,
  type Place,
  type RouteStage,
  type Stop,
  type TripData,
} from './shared'
import { TagChips, useTagView } from './Tags'
import ListSearch, { matchesSearch } from './modules/ListSearch'
import StageManager, { type StageTarget } from './StageManager'
import { useQuickActions, type QuickAction } from './QuickActions'
import { EditorPanel, MapEditorContext, useMapEditor } from './MapEditor'
import PlaceEditor from './PlaceEditor'
import PlaceInsights from './PlaceInsights'
import type { GeoResult } from './geoSearch'
import type { MapHit } from './MapSearch'
import Markdown from './Markdown'
import RouteStageCard from './RouteStageCard'
import { NotebookBacklinks, useNotebookNavigation } from './NotebookNavigation'
import { getCoordinates, type Coordinates } from './TripMap'
import VisitEditor from './VisitEditor'
import TravelView from './TravelView'
import RoadRouteMap from './RoadRouteMap'
import MapPaneSwitcher from './MapPaneSwitcher'
import { useCompactLayout } from './viewport'
import useMapFullscreen from './useMapFullscreen'
import './route.css'

const kinds = {
  stop: { title: 'Zwischenstopp', Icon: MapPin },
  sight: { title: 'Sehenswürdigkeit', Icon: Camera },
  sleep: { title: 'Schlafplatz', Icon: BedDouble },
}
type StopKind = keyof typeof kinds
interface EditorState {
  place?: Place
  initialResult?: GeoResult
  returnToMap?: boolean
  placeId?: number
  visit?: Stop
  coordinates?: Coordinates
  stageId?: number
  variantId?: number | null
}

function ordered(stops: Stop[]) {
  return [...stops].sort((a, b) => a.position - b.position || a.id - b.id)
}

function dayLabel(value: string) {
  return value
    ? new Intl.DateTimeFormat('de-DE', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date(value + 'T12:00:00'))
    : 'Flexible Stopps'
}

interface RouteProps {
  data: TripData
  reload: () => Promise<void>
  notify: (message: string) => void
  onJournal: (stop: Stop) => void
  initialMap?: boolean
}

export default function Route({ data, reload, notify, onJournal, initialMap = false }: RouteProps) {
  const { target, open } = useNotebookNavigation()
  const [viewMode, setViewMode] = useState<'sequence' | 'days' | 'travel'>('sequence')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | 'open' | 'visited' | 'sleep'>('all')
  const [reorder, setReorder] = useState(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [remove, setRemove] = useState<Stop | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(target?.kind === 'visit' ? target.id : null)
  const [preview, setPreview] = useState<MapHit | null>(null)
  const selected = data.stops.find((stop) => !stop.saved && stop.id === selectedId)
  const selectedPlace = selected && data.places.find((place) => place.id === selected.place_id)
  const selectedStage = selected && data.stages.find((stage) => stage.id === selected.stage_id)
  const selectedVariant = selectedStage?.variants.find((variant) => variant.id === selected?.variant_id)
  const areas = selected && data.notebook.areas.filter((area) => area.stop_ids.includes(selected.place_id))
  const [moving, setMoving] = useState<number | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [working, setWorking] = useState(false)
  const [recentVisitId, setRecentVisitId] = useState<number | null>(null)
  const quick = useQuickActions()
  const [stageEditor, setStageEditor] = useState<StageTarget | null>(() => {
    if (target?.kind === 'stage') {
      const stage = data.stages.find((s) => s.id === target.id)
      if (stage) return { type: 'stage', stage }
    }
    if (target?.kind === 'variant') {
      const stage = data.stages.find((s) => s.variants.some((v) => v.id === target.id))
      if (stage) return { type: 'variant', stage, variant: stage.variants.find((v) => v.id === target.id) }
    }
    return null
  })
  const allStops = useMemo(() => ordered(data.stops.filter((s) => !s.saved)), [data.stops])
  const route = useMemo(() => activeRoute(data), [data])
  const placesById = useMemo(() => new Map(data.places.map((place) => [place.id, place])), [data.places])
  const stopsByStage = useMemo(() => {
    const groups = new Map<number | null, Stop[]>()
    for (const stop of route) {
      const group = groups.get(stop.stage_id)
      if (group) group.push(stop)
      else groups.set(stop.stage_id, [stop])
    }
    return groups
  }, [route])
  const unplanned = useMemo(() => {
    const planned = new Set(data.visits.map((v) => v.place_id))
    return data.stops.filter((s) => s.saved && !planned.has(s.place_id) && getCoordinates(s))
  }, [data.stops, data.visits])
  const numbers = new Map(route.map((stop, index) => [stop.id, index + 1]))
  const mapped = selected && numbers.has(selected.id) && getCoordinates(selected) ? selected : null
  const [mobilePane, setMobilePane] = useState<'list' | 'map'>(mapped || initialMap ? 'map' : 'list')
  const compact = useCompactLayout()
  const { fullscreen, toggleFullscreen, fullscreenButtonRef } = useMapFullscreen(!!remove)
  function showForm() {
    if (fullscreen) toggleFullscreen()
    setMobilePane('list')
  }
  const editingMap = useMapEditor(!!editor, () => setMobilePane('map'), showForm)
  function openEditor(next: EditorState) {
    showForm()
    dismiss()
    setEditor(next)
  }
  function selectVisit(stop: Stop) {
    setPreview(null)
    setSelectedId(stop.id)
    if (numbers.has(stop.id) && getCoordinates(stop)) setMobilePane('map')
    else showForm()
  }
  function closeEditor() {
    if (editor?.returnToMap) setMobilePane('map')
    setEditor(null)
  }
  async function placeSaved() {
    closeEditor()
    try {
      await reload()
      notify('Ort für alle Besuche aktualisiert.')
    } catch {
      notify('Ort gespeichert. Bitte lade die Reise neu.')
    }
  }
  function openListVisit(stop: Stop) {
    selectVisit(stop)
    setFocusRequest((n) => n + 1)
  }
  function dismiss() {
    setSelectedId(null)
    setPreview(null)
  }
  const statusItems = route.filter((stop) => {
    if (status === 'sleep') return stop.kind === 'sleep'
    if (status === 'open') return !stop.done
    if (status === 'visited') return stop.done
    return true
  })
  const stageNames = new Map(data.stages.map((stage) => [stage.id, stage.name]))
  const view = useTagView(
    statusItems.filter((stop) =>
      matchesSearch(
        query,
        stop.title,
        stop.address,
        stop.notes,
        kinds[stop.kind].title,
        ...stop.tags,
        stop.date,
        stop.stage_id ? stageNames.get(stop.stage_id) : '',
      ),
    ),
    route,
  )
  const filtered = view.active || status !== 'all' || Boolean(query.trim())
  function resetFilters() {
    dismiss()
    view.resetTag()
    setQuery('')
    setStatus('all')
  }
  const visibleIds = useMemo(() => new Set(view.filtered.map((stop) => stop.id)), [view.filtered])
  const travel = viewMode === 'travel' && route.length > 0
  const daysView = viewMode === 'days' && !view.grouped
  const draggable = !travel && !daysView && !view.grouped && !filtered
  const canSort = reorder && draggable
  const byStage = draggable && data.stages.length > 0
  let sections = view.groups
  if (daysView) {
    const days = new Map<string, Stop[]>()
    for (const stop of view.filtered) {
      const key = stop.date || ''
      if (!days.has(key)) days.set(key, [])
      days.get(key)!.push(stop)
    }
    sections = [...days]
      .sort(([a], [b]) => (a || '9999').localeCompare(b || '9999'))
      .map(([key, items]) => ({ key, label: dayLabel(key), items }))
  }
  const root = '/api/trips/' + data.trip.id + '/visits'
  const create = (coordinates?: Coordinates, stage?: RouteStage, variantId = stage?.active_variant_id) =>
    openEditor({ coordinates, stageId: stage?.id, variantId })
  const mutate = async (operation: () => Promise<unknown>, success: string) => {
    if (working) return
    setWorking(true)
    try {
      await operation()
      await reload()
      notify(success)
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Die Änderung konnte nicht gespeichert werden.')
    } finally {
      setWorking(false)
    }
  }
  const move = (from: Stop, to: Stop, siblings: Stop[]) => {
    if (from.id === to.id || from.stage_id !== to.stage_id) return
    const routeIds = siblings.map((stop) => stop.id)
    const members = new Set(routeIds)
    const source = routeIds.indexOf(from.id)
    const target = routeIds.indexOf(to.id)
    routeIds.splice(source, 1)
    routeIds.splice(target, 0, from.id)
    let next = 0
    const ids = allStops.map((stop) => (members.has(stop.id) ? routeIds[next++] : stop.id))
    void mutate(() => api(root + '/order', 'PUT', { ids }), 'Reihenfolge gespeichert.')
  }
  const toggleVisited = (stop: Stop) =>
    void mutate(
      async () => {
        await api(root + '/' + stop.id, 'PATCH', { done: !stop.done })
        if (!stop.done) setRecentVisitId(stop.id)
      },
      stop.done ? 'Stopp wieder geöffnet.' : 'Stopp als besucht markiert.',
    )
  function moveToStage(from: Stop, stageId: number | null, before?: Stop) {
    if (working || from.stage_id === stageId) return
    const stage = data.stages.find((s) => s.id === stageId)
    const remaining = allStops.filter((s) => s.id !== from.id)
    const position = before ? remaining.findIndex((s) => s.id === before.id) : remaining.length
    setMoving(null)
    void mutate(
      () =>
        api(root + '/' + from.id, 'PATCH', {
          stage_id: stageId,
          variant_id: stage?.active_variant_id ?? null,
          position,
        }),
      stage ? 'Nach „' + stage.name + '“ verschoben.' : 'Stopp aus der Etappe gelöst.',
    )
  }
  function dragStart(event: DragEvent, stop: Stop) {
    setDragging(stop.id)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(stop.id))
  }
  function dropArea(stageId: number | null) {
    const source = route.find((stop) => stop.id === dragging)
    if (!source || source.stage_id === stageId) return {}
    return {
      className: 'rr-stage-drop',
      onDragOver: (event: DragEvent) => event.preventDefault(),
      onDrop: (event: DragEvent) => {
        event.preventDefault()
        setDragging(null)
        moveToStage(source, stageId)
      },
    }
  }
  function actions(stop: Stop, mapStage?: RouteStage, fromMap = false): QuickAction[] {
    const place = placesById.get(stop.place_id)
    const editPlace = place
      ? [
          {
            label: 'Ort und Position bearbeiten',
            icon: MapPin,
            onClick: () => openEditor({ place, returnToMap: fromMap }),
          },
        ]
      : []
    if (stop.saved)
      return [
        {
          label: 'Zur Route hinzufügen',
          icon: Plus,
          onClick: () =>
            openEditor({ placeId: stop.place_id, stageId: mapStage?.id, variantId: mapStage?.active_variant_id }),
        },
        ...editPlace,
        { label: 'Ort öffnen', icon: MapPin, onClick: () => open({ kind: 'stop', id: stop.place_id }) },
        { label: 'Navigation starten', icon: Navigation, href: navUrl(stop) },
      ]
    const siblings = stopsByStage.get(stop.stage_id) ?? []
    const index = siblings.findIndex((item) => item.id === stop.id)
    return [
      { label: 'Navigation starten', icon: Navigation, href: navUrl(stop) },
      {
        label: stop.done ? 'Wieder öffnen' : 'Als besucht markieren',
        icon: Check,
        onClick: () => toggleVisited(stop),
        disabled: working,
      },
      { label: 'Besuch bearbeiten', icon: Pencil, onClick: () => openEditor({ visit: stop }) },
      ...editPlace,
      ...(data.stages.length
        ? [
            {
              label: 'Etappe wechseln',
              icon: Layers3,
              onClick: () => {
                if (travel || fromMap) openEditor({ visit: stop })
                else setMoving(stop.id)
              },
            },
          ]
        : []),
      { label: 'Ins Tagebuch schreiben', icon: BookOpen, onClick: () => onJournal(stop) },
      {
        label: 'Ort auf der Ortekarte öffnen',
        icon: MapPin,
        onClick: () => open({ kind: 'stop', id: stop.place_id }),
      },
      {
        label: 'Nach oben',
        icon: ArrowUp,
        disabled: working || index <= 0,
        onClick: () => move(stop, siblings[index - 1], siblings),
      },
      {
        label: 'Nach unten',
        icon: ArrowDown,
        disabled: working || index < 0 || index >= siblings.length - 1,
        onClick: () => move(stop, siblings[index + 1], siblings),
      },
      { label: 'Aus Route entfernen', icon: Trash2, danger: true, onClick: () => setRemove(stop) },
    ]
  }
  const renderStop = (stop: Stop, siblings: Stop[], index: number) => {
    const { Icon, title } = kinds[stop.kind as StopKind] || kinds.stop
    const stage = data.stages.find((item) => item.id === stop.stage_id)
    const branch = stage?.variants.find((variant) => variant.id === stop.variant_id)
    return (
      <article
        className={'rr-stop' + (stop.done ? ' completed' : '') + (dragging === stop.id ? ' dragging' : '')}
        onContextMenu={(event) => quick.open(event, actions(stop), stop.title)}
        data-selected={selectedId === stop.id || undefined}
        key={stop.id}
        onDragOver={(event) => {
          if (draggable && dragging !== null) event.preventDefault()
        }}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
          const from = route.find((item) => item.id === dragging)
          if (from && from.stage_id !== stop.stage_id) moveToStage(from, stop.stage_id, stop)
          else if (from) move(from, stop, siblings)
          setDragging(null)
        }}
      >
        <div
          className="rr-stop-symbol"
          draggable={draggable && !working}
          title={draggable ? 'Zum Verschieben ziehen' : undefined}
          onDragStart={(event) => dragStart(event, stop)}
          onDragEnd={() => setDragging(null)}
          data-kind={stop.kind}
          aria-label={'Position ' + numbers.get(stop.id)}
        >
          {numbers.get(stop.id)}
        </div>
        <button
          className="rr-stop-info"
          aria-label={'Details zu ' + stop.title}
          aria-pressed={selectedId === stop.id}
          onClick={() => openListVisit(stop)}
        >
          <strong className="rr-stop-title">{stop.title}</strong>
          <span className="rr-stop-overline">
            <Icon size={13} aria-label={title} />
            {daysView ? title : stop.date ? dateLabel(stop.date) : 'Flexibel'}
            {stop.time && ' · ' + stop.time.slice(0, 5)}
          </span>
          {stop.kind === 'sleep' && stop.end_date && <small>Bis {dateLabel(stop.end_date)}</small>}
          {stage && !byStage && <small>{stage.name}</small>}
          {branch && <small>{branch.name}</small>}
        </button>
        <div className="rr-stop-actions">
          {!canSort && quick.button(actions(stop), stop.title)}
          <button
            className={'rr-done' + (stop.done ? ' checked' : '')}
            aria-pressed={!!stop.done}
            title={stop.done ? 'Wieder offen markieren' : 'Als besucht markieren'}
            aria-label={stop.title + (stop.done ? ' wieder offen markieren' : ' als besucht markieren')}
            disabled={working}
            onClick={() => toggleVisited(stop)}
          >
            <span>
              <Check size={14} />
            </span>
          </button>
        </div>
        {data.stages.length > 0 && (canSort || moving === stop.id) && (
          <div className="rr-stop-stage">
            <Layers3 size={15} />
            <select
              aria-label={'Etappe für ' + stop.title}
              value={stop.stage_id ?? ''}
              disabled={working}
              onChange={(event) => moveToStage(stop, Number(event.target.value) || null)}
            >
              <option value="">Ohne Etappe</option>
              {data.stages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name}
                </option>
              ))}
            </select>
            {!canSort && (
              <button className="btn-icon" aria-label="Etappenwahl schließen" onClick={() => setMoving(null)}>
                <X size={15} />
              </button>
            )}
          </div>
        )}
        {canSort && siblings.length > 1 && (
          <div className="rr-order-tools">
            <button
              disabled={working || index === 0}
              title="Stopp nach oben"
              aria-label={stop.title + ' nach oben'}
              onClick={() => move(stop, siblings[index - 1], siblings)}
            >
              <ArrowUp size={14} />
            </button>
            <span
              className="rr-grip"
              draggable={!working}
              title="An eine andere Routenposition ziehen"
              onDragStart={(event) => dragStart(event, stop)}
              onDragEnd={() => setDragging(null)}
            >
              <GripVertical size={15} />
            </span>
            <button
              disabled={working || index === siblings.length - 1}
              title="Stopp nach unten"
              aria-label={stop.title + ' nach unten'}
              onClick={() => move(stop, siblings[index + 1], siblings)}
            >
              <ArrowDown size={14} />
            </button>
          </div>
        )}
      </article>
    )
  }
  const visitDetails = selected && (
    <article className="rr-stop-detail" aria-label={selected.title}>
      <header>
        <div className="rr-detail-badges">
          <span>{(kinds[selected.kind as StopKind] || kinds.stop).title}</span>
          {!selected.date && <span>Flexibel</span>}
          {selected.done && <span>Besucht</span>}
        </div>
        {mapped && <h2>{selected.title}</h2>}
      </header>
      <div className="rr-detail-toolbar">
        <button className="btn btn-primary" onClick={() => openEditor({ visit: selected })}>
          <Pencil size={15} /> Bearbeiten
        </button>
        <button
          className="btn btn-secondary"
          aria-pressed={!!selected.done}
          disabled={working}
          aria-label={selected.done ? 'Wieder offen markieren' : 'Als besucht markieren'}
          onClick={() => toggleVisited(selected)}
        >
          <Check size={15} /> {selected.done ? 'Besucht' : 'Als besucht'}
        </button>
        <a
          href={navUrl(selected)}
          target="_blank"
          rel="noreferrer"
          className="btn btn-secondary"
          title="Navigation öffnen"
          aria-label="Navigation öffnen"
        >
          <Navigation size={16} />
        </a>
      </div>
      {selectedPlace && (
        <button
          type="button"
          className="rr-text-action"
          onClick={() => openEditor({ place: selectedPlace, returnToMap: !!mapped })}
        >
          <MapPin size={15} /> {getCoordinates(selected) ? 'Ort und Position bearbeiten' : 'Position ergänzen'}
        </button>
      )}
      {selectedPlace?.image && (
        <img className="rr-visit-image" src={selectedPlace.image.url} alt={selectedPlace.title} />
      )}
      <TagChips tags={selected.tags} />
      {selectedStage && (
        <p>
          <Layers3 size={16} />
          <span>
            {selectedStage.name}
            {selectedVariant && ' · ' + selectedVariant.name}
            {!numbers.has(selected.id) && ' (inaktive Variante)'}
          </span>
        </p>
      )}
      {(selected.date || selected.time) && (
        <p>
          <CalendarDays size={16} />
          <span>
            {selected.date && dayLabel(selected.date)}
            {selected.time ? (selected.date ? ' · ' : '') + selected.time.slice(0, 5) + ' Uhr' : ''}
            {selected.end_date ? ' bis ' + dayLabel(selected.end_date) : ''}
          </span>
        </p>
      )}
      {(selected.address || getCoordinates(selected)) && (
        <p>
          <MapPin size={16} />
          <span>{selected.address || getCoordinates(selected)?.join(', ')}</span>
        </p>
      )}
      {selected.lat != null && selected.lon != null && (
        <PlaceInsights title={selected.title} lat={selected.lat} lon={selected.lon} />
      )}
      {selected.notes && <Markdown text={selected.notes} className="rr-detail-notes" />}
      {selectedPlace?.links.map((link, index) => (
        <a key={index} href={link.url} className="rr-text-action" target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> {link.label || link.url}
        </a>
      ))}
      <NotebookBacklinks target={{ kind: 'stop', id: selected.place_id }} />
      {!!areas?.length && (
        <div className="notebook-backlinks">
          <span>Gebiete</span>
          {areas.map((area) => (
            <button key={area.id} onClick={() => open({ kind: 'area', id: area.id })}>
              {area.name}
            </button>
          ))}
        </div>
      )}
      <div className="rr-detail-footer">
        <button className="rr-text-action" onClick={() => open({ kind: 'stop', id: selected.place_id })}>
          <MapPin size={15} /> Ort auf der Ortekarte öffnen
        </button>
        <button className="rr-text-action" onClick={() => onJournal(selected)}>
          <BookOpen size={15} /> Ins Tagebuch schreiben
        </button>
        <button
          title="Aus Route entfernen"
          aria-label="Aus Route entfernen"
          className="btn-icon rr-delete"
          onClick={() => setRemove(selected)}
        >
          <Trash2 size={15} />
        </button>
      </div>
    </article>
  )
  return (
    <MapEditorContext.Provider value={editingMap}>
      <section className="rr-route-page" aria-label="Routenplanung">
        {compact && !fullscreen && (
          <MapPaneSwitcher
            listLabel={editor?.place ? 'Ort' : editor ? 'Stopp' : 'Routenplan'}
            listId="route-list"
            mapId="route-map"
            listActive={mobilePane === 'list'}
            onChange={(list) => {
              const pane = list ? 'list' : 'map'
              if (pane === mobilePane) return
              dismiss()
              setMobilePane(pane)
            }}
          />
        )}
        <div className={'rr-route-layout rr-pane-' + mobilePane + (fullscreen ? ' rr-route-full' : '')}>
          <aside id="route-list" className="rr-itinerary" aria-label="Route und Etappen">
            {editor?.place ? (
              <PlaceEditor data={data} existing={editor.place} onClose={closeEditor} onSaved={placeSaved} />
            ) : editor ? (
              <VisitEditor data={data} {...editor} reload={reload} notify={notify} onClose={closeEditor} />
            ) : selected && !mapped ? (
              <EditorPanel title={selected.title} busy={false} onClose={dismiss}>
                {visitDetails}
              </EditorPanel>
            ) : (
              <>
                <header className="rr-page-lead">
                  <div>
                    <h1>Routenplanung</h1>
                    <p>
                      {route.length
                        ? `${route.filter((stop) => stop.done).length} von ${route.length} besucht`
                        : 'Noch keine Stopps'}
                      {data.stages.length > 0 &&
                        ` · ${data.stages.length} ${data.stages.length === 1 ? 'Etappe' : 'Etappen'}`}
                    </p>
                  </div>
                  <div className="rr-route-actions">
                    <button className="btn btn-primary" onClick={() => create()}>
                      <Plus size={16} /> Stopp hinzufügen
                    </button>
                    <button
                      className="btn btn-secondary"
                      title="Etappe anlegen"
                      aria-label="Etappe anlegen"
                      onClick={() => {
                        resetFilters()
                        view.setGrouped(false)
                        setFiltersOpen(false)
                        setViewMode('sequence')
                        setStageEditor({ type: 'stage' })
                      }}
                    >
                      <Plus size={15} /> Etappe
                    </button>
                    {!travel && (route.length > 1 || data.stages.length > 1) && (
                      <button
                        className="btn-icon rr-sort-toggle"
                        title={canSort ? 'Sortieren beenden' : 'Reihenfolge ändern'}
                        aria-label={canSort ? 'Sortieren beenden' : 'Reihenfolge ändern'}
                        aria-pressed={canSort}
                        onClick={() => {
                          resetFilters()
                          setViewMode('sequence')
                          view.setGrouped(false)
                          setFiltersOpen(false)
                          setReorder(!canSort)
                        }}
                      >
                        {canSort ? <Check size={17} /> : <ArrowUpDown size={17} />}
                      </button>
                    )}
                  </div>
                </header>
                {(route.length > 0 || data.stages.length > 0) && (
                  <div className="rr-view-options">
                    {!travel && (
                      <>
                        <ListSearch
                          query={query}
                          items={statusItems.filter(view.matchesTag)}
                          title={(stop) => stop.title}
                          label="Route durchsuchen"
                          placeholder="Stopp, Etappe oder Tag"
                          onQueryChange={(text) => {
                            dismiss()
                            setQuery(text)
                            setReorder(false)
                          }}
                        />
                        <button
                          className={
                            'btn-icon rr-filter-toggle' +
                            (view.active || status !== 'all' || view.grouped ? ' enabled' : '')
                          }
                          aria-label="Route filtern und gruppieren"
                          title="Route filtern und gruppieren"
                          aria-expanded={filtersOpen}
                          onClick={() => setFiltersOpen(!filtersOpen)}
                        >
                          <SlidersHorizontal size={17} />
                        </button>
                      </>
                    )}
                    <div className="rr-sequence-toggle" role="group" aria-label="Reiseverlauf anzeigen">
                      <button
                        className={!travel && !daysView && !view.grouped ? 'active' : ''}
                        aria-pressed={!travel && !daysView && !view.grouped}
                        onClick={() => {
                          view.setGrouped(false)
                          setViewMode('sequence')
                          setReorder(false)
                        }}
                      >
                        <List size={14} />
                        Routenfolge
                      </button>
                      <button
                        className={daysView ? 'active' : ''}
                        aria-pressed={daysView}
                        onClick={() => {
                          view.setGrouped(false)
                          setViewMode('days')
                          setReorder(false)
                        }}
                      >
                        <CalendarDays size={14} />
                        Nach Reisetag
                      </button>
                      {route.length > 0 && (
                        <button
                          className={travel ? 'active' : ''}
                          aria-pressed={travel}
                          onClick={() => {
                            resetFilters()
                            view.setGrouped(false)
                            setFiltersOpen(false)
                            setReorder(false)
                            setViewMode('travel')
                          }}
                        >
                          <Navigation size={14} /> Unterwegs
                        </button>
                      )}
                    </div>
                    {filtersOpen && (
                      <div className="rr-tag-options" onChange={dismiss} onClick={() => setReorder(false)}>
                        <select
                          className="rr-status-filter"
                          aria-label="Stopps anzeigen"
                          value={status}
                          onChange={(event) => {
                            setStatus(event.target.value as typeof status)
                            setReorder(false)
                          }}
                        >
                          <option value="all">Alle Stopps</option>
                          <option value="open">Noch offen</option>
                          <option value="visited">Besucht</option>
                          <option value="sleep">Schlafplätze</option>
                        </select>
                        {view.hasTags && view.controls}
                      </div>
                    )}
                    {filtered && (
                      <div className="rr-filter-summary">
                        <span role="status">
                          {view.filtered.length} von {route.length} Stopps
                        </span>
                        <button className="text-link" onClick={resetFilters}>
                          <X size={14} /> Zurücksetzen
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="rr-itinerary-scroll">
                  {stageEditor && (!stageEditor.stage || !byStage) && (
                    <StageManager
                      target={stageEditor}
                      tripId={data.trip.id}
                      reload={reload}
                      notify={notify}
                      onClose={() => setStageEditor(null)}
                    />
                  )}
                  {canSort && (
                    <div className="rr-filter-summary">
                      <span>{byStage ? 'Stopps oder Etappen verschieben' : 'Stopps verschieben'}</span>
                      <button className="text-link" onClick={() => setReorder(false)}>
                        Fertig
                      </button>
                    </div>
                  )}
                  {travel ? (
                    <TravelView
                      route={route}
                      recentVisitId={recentVisitId}
                      working={working}
                      onOpen={openListVisit}
                      onDone={toggleVisited}
                      onJournal={onJournal}
                      actions={actions}
                    />
                  ) : byStage ? (
                    <>
                      {data.stages.map((stage) => {
                        const items = stopsByStage.get(stage.id) ?? []
                        return (
                          <div key={stage.id} {...dropArea(stage.id)}>
                            <RouteStageCard
                              stage={stage}
                              stages={data.stages}
                              editor={stageEditor}
                              onEdit={setStageEditor}
                              sorting={canSort}
                              reload={reload}
                              notify={notify}
                              onMoveStage={(ids) =>
                                void mutate(
                                  () => api('/api/trips/' + data.trip.id + '/stages/order', 'PUT', { ids }),
                                  'Etappen neu sortiert.',
                                )
                              }
                              count={items.length}
                              stops={allStops}
                              showAlternatives
                              working={working}
                              onSwitch={(variantId) => {
                                const path =
                                  '/api/trips/' +
                                  data.trip.id +
                                  '/stages/' +
                                  stage.id +
                                  '/variants/' +
                                  variantId +
                                  '/activate'
                                dismiss()
                                void mutate(() => api(path, 'PUT'), 'Routenvariante gewechselt.')
                              }}
                              onSelect={openListVisit}
                              onMove={move}
                              onAdd={(variantId) => create(undefined, stage, variantId)}
                            >
                              {items.length > 0 && (
                                <div className="rr-day-stops">
                                  {items.map((stop, index) => renderStop(stop, items, index))}
                                </div>
                              )}
                            </RouteStageCard>
                          </div>
                        )
                      })}
                      {(dragging !== null || view.filtered.some((stop) => stop.stage_id === null)) && (
                        <div
                          {...dropArea(null)}
                          className={'rr-day' + (dragging !== null ? ' rr-stage-drop' : '')}
                        >
                          <h2>Ohne Etappe</h2>
                          <div className="rr-day-stops">
                            {view.filtered
                              .filter((stop) => stop.stage_id === null)
                              .map((stop, index, items) => renderStop(stop, items, index))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : route.length === 0 ? (
                    <div className="rr-empty">
                      <span className="rr-empty-icon">
                        <Flag />
                      </span>
                      <h2>Wo beginnt deine Reise?</h2>
                      <p>Wähle deinen ersten Ort aus der Sammlung oder lege direkt ein neues Ziel an.</p>
                      <button className="btn btn-secondary" onClick={() => create()}>
                        <Plus size={15} />
                        Ersten Stopp anlegen
                      </button>
                    </div>
                  ) : view.filtered.length === 0 ? (
                    <div className="rr-empty">
                      <h2>Keine passenden Orte</h2>
                      <p>Ändere die Suche oder setze die Filter zurück.</p>
                    </div>
                  ) : (
                    sections.map(({ key, label, items }) => {
                      const stops = (
                        <div className="rr-day-stops">
                          {items.map((stop, index) => renderStop(stop, items, index))}
                        </div>
                      )
                      return label ? (
                        <details className="rr-day" key={key + query + status} open>
                          <summary>
                            {daysView && <CalendarDays size={16} />} {label} <small>{items.length}</small>
                          </summary>
                          {stops}
                        </details>
                      ) : (
                        <div className="rr-day" key={key}>
                          {stops}
                        </div>
                      )
                    })
                  )}
                </div>
              </>
            )}
          </aside>
          <RoadRouteMap
            tripId={data.trip.id}
            places={data.places}
            preview={preview}
            onPreview={setPreview}
            onPlanResult={(initialResult, stage) =>
              openEditor({ initialResult, stageId: stage?.id, variantId: stage?.active_variant_id, returnToMap: true })
            }
            stages={data.stages}
            route={route}
            visibleIds={visibleIds}
            unplanned={unplanned}
            onStopContext={(event, stop, stage) => quick.open(event, actions(stop, stage, true), stop.title)}
            onMapContext={(event, coords, stage) =>
              quick.open(
                event,
                [
                  { label: 'Hier Stopp hinzufügen', icon: Plus, onClick: () => create(coords, stage) },
                  {
                    label: 'Navigation starten',
                    icon: Navigation,
                    href: navUrl({ title: '', address: '', lat: coords[0], lon: coords[1] }),
                  },
                ],
                'Kartenpunkt',
              )
            }
            onPlan={(placeId, stage) =>
              openEditor({ placeId, stageId: stage?.id, variantId: stage?.active_variant_id })
            }
            onCorrect={(stop) => {
              const place = placesById.get(stop.place_id)
              if (place) openEditor({ place, returnToMap: true })
            }}
            onPick={create}
            onSelect={selectVisit}
            focusRequest={focusRequest}
            mobileMap={compact && mobilePane === 'map'}
            selected={mapped}
            detail={visitDetails}
            onDismiss={dismiss}
            fullscreen={fullscreen}
            onToggleFullscreen={toggleFullscreen}
            fullscreenButtonRef={fullscreenButtonRef}
          />
        </div>
        {quick.menu}
        {remove && (
          <Modal title="Besuch aus Route entfernen?" busy={working} onClose={() => setRemove(null)}>
            <p>
              Diesen Besuch von „{remove.title}“ aus der Route entfernen? Den Ort findest du weiterhin auf der
              Ortekarte.
            </p>
            <div className="actions">
              <button className="btn btn-secondary" onClick={() => setRemove(null)}>
                Abbrechen
              </button>
              <button
                className="btn btn-danger"
                disabled={working}
                onClick={() =>
                  void mutate(async () => {
                    await api(root + '/' + remove.id, 'DELETE')
                    dismiss()
                    setRemove(null)
                  }, 'Besuch aus der Route entfernt.')
                }
              >
                Besuch entfernen
              </button>
            </div>
          </Modal>
        )}
      </section>
    </MapEditorContext.Provider>
  )
}
