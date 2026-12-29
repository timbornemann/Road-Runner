import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  Compass,
  Crosshair,
  Expand,
  List,
  MapPin,
  MapPinPlus,
  Minimize,
  Plus,
  Pencil,
  Navigation,
  Trash2,
  Route as RouteIcon,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type { NotebookSource } from './NotebookTypes'
import { useNotebookNavigation } from './NotebookNavigation'
import { MapEditorContext, useMapEditor } from './MapEditor'
import { useQuickActions, type QuickAction } from './QuickActions'
import { api, Modal, navUrl, type Place, type TripData } from './shared'
import ListSearch, { matchesSearch } from './modules/ListSearch'
import PlaceMapDetails from './PlaceMapDetails'
import MapSearch from './MapSearch'
import MapPaneSwitcher from './MapPaneSwitcher'
import { useCompactLayout } from './viewport'
import useMapFullscreen from './useMapFullscreen'
import PlaceEditor from './PlaceEditor'
import PlacesMap, { type Focus } from './PlacesMap'
import { geoKey, type GeoResult, type Viewport } from './geoSearch'
import PlacesDiscovery from './PlacesDiscovery'
import { categoryIcon, PlaceGlyph, usePlaceIcons } from './PlaceSymbols'
import VisitEditor from './VisitEditor'
import './places.css'

interface Props {
  data: TripData
  reload: () => Promise<void>
  notify: (message: string) => void
  initialPlaceId?: number
  linkSource?: NotebookSource
  onOpenVisit: (id: number) => void
}
type Editor = { existing?: Place; initial?: Partial<Place> }
export default function Places({ data, reload, notify, initialPlaceId, linkSource, onOpenVisit }: Props) {
  const quick = useQuickActions()
  const { open } = useNotebookNavigation()
  const { icons } = usePlaceIcons()
  const [source, setSource] = useState<'own' | 'discover'>('own')
  const [selected, setSelected] = useState<number | undefined>(initialPlaceId)
  const [candidate, setCandidate] = useState<GeoResult | null>(null)
  const [results, setResults] = useState<GeoResult[]>([])
  const [provider, setProvider] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [tag, setTag] = useState('')
  const [planned, setPlanned] = useState('')
  const [filters, setFilters] = useState(false)
  const [mobileList, setMobileList] = useState(!!linkSource)
  const compact = useCompactLayout()
  const [view, setView] = useState<Viewport | null>(null)
  const selectedPlace = data.places.find((p) => p.id === selected)
  const unplaced =
    selectedPlace && (selectedPlace.lat === null || selectedPlace.lon === null) ? selectedPlace : undefined
  const card = useRef<HTMLElement>(null)
  const mapWrap = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<Focus | null>(() =>
    selectedPlace?.lat != null && selectedPlace.lon !== null
      ? { coords: [selectedPlace.lat, selectedPlace.lon] }
      : null,
  )
  const [placing, setPlacing] = useState<{ placeId?: number } | null>(null)
  const [editor, setEditor] = useState<Editor | null>(linkSource ? {} : null)
  const [visitPlace, setVisitPlace] = useState<number | null>(null)
  const [remove, setRemove] = useState<Place | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const { fullscreen, toggleFullscreen, fullscreenButtonRef } = useMapFullscreen(!!remove)
  function showForm() {
    if (fullscreen) toggleFullscreen()
    setMobileList(true)
  }
  const editingMap = useMapEditor(!!editor || !!visitPlace, () => setMobileList(false), showForm)
  function edit(next: Editor) {
    showForm()
    dismiss()
    setPlacing(null)
    setEditor(next)
  }
  function plan(id: number) {
    showForm()
    dismiss()
    setPlacing(null)
    setVisitPlace(id)
  }
  function actions(place: Place): QuickAction[] {
    return [
      { label: 'Auf Karte zeigen', icon: MapPin, onClick: () => showPlace(place) },
      { label: 'Zur Route hinzufügen', icon: RouteIcon, onClick: () => plan(place.id) },
      { label: 'Ort bearbeiten', icon: Pencil, onClick: () => edit({ existing: place }) },
      { label: 'Navigation starten', icon: Navigation, href: navUrl(place) },
      {
        label: 'Ort löschen',
        icon: Trash2,
        danger: true,
        onClick: () => {
          setDeleteError('')
          setRemove(place)
        },
      },
    ]
  }
  const used = useMemo(() => new Set(data.visits.map((v) => v.place_id)), [data.visits])
  const osmPlaces = useMemo(
    () => new Map(data.places.filter((p) => p.osm_type && p.osm_id).map((p) => [p.osm_type + '/' + p.osm_id, p])),
    [data.places],
  )
  const categories = useMemo(
    () => Array.from(new Set(data.places.map((p) => p.category))).sort((a, b) => a.localeCompare(b, 'de')),
    [data.places],
  )
  const tags = useMemo(
    () => Array.from(new Set(data.places.flatMap((p) => p.tags))).sort((a, b) => a.localeCompare(b, 'de')),
    [data.places],
  )
  const visited = useMemo(() => new Set(data.visits.filter((v) => v.done).map((v) => v.place_id)), [data.visits])
  const scoped = useMemo(() => {
    return data.places
      .filter(
        (p) =>
          (!category || p.category === category) &&
          (!tag || p.tags.includes(tag)) &&
          (!planned ||
            (planned === 'visited'
              ? visited.has(p.id)
              : planned === 'unplaced'
                ? p.lat === null || p.lon === null
                : used.has(p.id) === (planned === 'yes'))),
      )
      .sort((a, b) => a.title.localeCompare(b.title, 'de'))
  }, [data.places, category, tag, planned, visited, used])
  const filtered = useMemo(
    () => scoped.filter((p) => matchesSearch(query, p.title, p.category, p.address, p.description, ...p.tags)),
    [scoped, query],
  )
  const hasFilters = Boolean(category || tag || planned || query.trim())
  function reset() {
    dismiss()
    setQuery('')
    setCategory('')
    setPlanned('')
    setTag('')
  }
  const mapResults = useMemo(() => {
    const pins = source === 'discover' ? results.filter(r => !osmPlaces.has(geoKey(r))) : []
    if (candidate && !pins.some(r => geoKey(r) === geoKey(candidate))) pins.push(candidate)
    return pins
  }, [source, results, osmPlaces, candidate])
  const visiblePlaces = useMemo(() => {
    if (source === 'discover') return data.places
    if (selectedPlace && !filtered.some((p) => p.id === selectedPlace.id)) return [...filtered, selectedPlace]
    return filtered
  }, [source, filtered, data.places, selectedPlace])
  const hasDetail = !!(selectedPlace || candidate)
  const linkedPlace = data.places.find((p) => p.id === initialPlaceId)
  useEffect(() => {
    if (linkedPlace) showPlace(linkedPlace)
    else {
      setSelected(undefined)
      setCandidate(null)
    }
  }, [initialPlaceId])
  useEffect(() => {
    if (unplaced) card.current?.focus({ preventScroll: true })
  }, [unplaced?.id])
  function showPlace(p: Place, center = true) {
    setSelected(p.id)
    setCandidate(null)
    setPlacing(null)
    setMobileList(false)
    if (center && p.lat !== null && p.lon !== null) setFocus({ coords: [p.lat, p.lon] })
  }
  function showResult(r: GeoResult, center = true) {
    const stored = osmPlaces.get(geoKey(r))
    if (stored) {
      showPlace(stored, center)
      return
    }
    setSelected(undefined)
    setCandidate(r)
    setPlacing(null)
    setMobileList(false)
    if (center) setFocus({ coords: [r.lat, r.lon] })
  }
  function dismiss() {
    setSelected(undefined)
    setCandidate(null)
  }
  function closeUnplaced() {
    dismiss()
    mapWrap.current?.querySelector<HTMLElement>('.pl-map-surface')?.focus({ preventScroll: true })
  }
  function switchSource(next: typeof source) {
    if (next === source) return
    dismiss()
    setPlacing(null)
    setSource(next)
  }
  function pick(coords: [number, number]) {
    const existing = placing?.placeId ? data.places.find((p) => p.id === placing.placeId) : undefined
    setPlacing(null)
    if (existing) edit({ existing, initial: { ...existing, lat: coords[0], lon: coords[1] } })
    else edit({ initial: { lat: coords[0], lon: coords[1] } })
  }
  async function saved(place: Place) {
    if (linkSource) {
      await reload()
      notify('Ort angelegt und verknüpft.')
      open(linkSource)
      return
    }
    setEditor(null)
    try {
      await reload()
      showPlace(place)
      notify('Ort in der Sammlung gespeichert.')
    } catch {
      notify('Ort gespeichert. Die Ansicht konnte noch nicht aktualisiert werden.')
    }
  }
  async function confirmDelete() {
    if (!remove || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await api('/api/trips/' + data.trip.id + '/places/' + remove.id, 'DELETE')
    } catch (cause) {
      setDeleteError((cause as Error).message)
      setDeleting(false)
      return
    }
    setDeleting(false)
    setRemove(null)
    dismiss()
    try {
      await reload()
      notify('Ort gelöscht.')
    } catch {
      notify('Ort gelöscht. Die Ansicht konnte noch nicht aktualisiert werden.')
    }
  }
  const point = selectedPlace ?? candidate
  const detail = point && (
    <PlaceMapDetails
      data={data}
      place={selectedPlace}
      candidate={candidate}
      icons={icons}
      onVisit={plan}
      onOpenVisit={onOpenVisit}
      onEdit={(place) => edit({ existing: place })}
      onDelete={(place) => {
        setDeleteError('')
        setRemove(place)
      }}
      onLocate={(place) => {
        setPlacing({ placeId: place.id })
        dismiss()
        setMobileList(false)
      }}
      onSaveResult={(result) => edit({ initial: { ...result, icon: categoryIcon(result.category) } })}
    />
  )
  return (
    <MapEditorContext.Provider value={editingMap}>
      <section className="places-page" aria-label="Ortekarte">
        {compact && !fullscreen && (
          <MapPaneSwitcher
            listLabel={editor ? 'Ort' : visitPlace ? 'Stopp' : 'Orte & Suche'}
            listId="places-list"
            mapId="places-map"
            listActive={mobileList}
            onChange={(list) => {
              if (list === mobileList) return
              dismiss()
              setPlacing(null)
              setMobileList(list)
            }}
          />
        )}
        <div className={'pl-atlas' + (fullscreen ? ' pl-full' : '') + (mobileList ? ' pl-list-visible' : '')}>
          <aside id="places-list" className="pl-panel" aria-label="Ortssammlung und Suche">
            {editor ? (
              <PlaceEditor
                data={data}
                existing={editor.existing}
                initial={editor.initial}
                onClose={() => (linkSource ? open(linkSource) : setEditor(null))}
                createLinked={
                  linkSource
                    ? async (fields) =>
                        (
                          await api<{ target: Place }>(
                            '/api/trips/' + data.trip.id + '/notebook/links/create-target',
                            'POST',
                            {
                              source_type: linkSource.kind,
                              source_id: linkSource.id,
                              target_type: 'place',
                              fields,
                            },
                          )
                        ).target
                    : undefined
                }
                onSaved={saved}
              />
            ) : visitPlace ? (
              <VisitEditor
                data={data}
                placeId={visitPlace}
                reload={reload}
                notify={notify}
                onClose={() => setVisitPlace(null)}
              />
            ) : (
              <>
                <header className="pl-head">
                  <div>
                    <h1>Ortekarte</h1>
                    <p className="pl-subtitle">
                      {data.places.length} {data.places.length === 1 ? 'gespeicherter Ort' : 'gespeicherte Orte'}
                    </p>
                  </div>
                  <button className="btn btn-primary" onClick={() => edit({})}>
                    <Plus size={16} /> Ort anlegen
                  </button>
                </header>
                <div className="pl-tabs pl-switch">
                  <button aria-pressed={source === 'own'} onClick={() => switchSource('own')}>
                    <List size={15} /> Sammlung
                  </button>
                  <button aria-pressed={source === 'discover'} onClick={() => switchSource('discover')}>
                    <Compass size={15} /> Entdecken
                  </button>
                </div>
                {source === 'own' ? (
                  <>
                    <div className="pl-tools">
                      <ListSearch
                        items={scoped}
                        query={query}
                        title={(place) => place.title}
                        label="Gespeicherte Orte suchen"
                        placeholder="Ort, Adresse oder Tag"
                        onQueryChange={(text) => {
                          dismiss()
                          setQuery(text)
                        }}
                      />
                      <button
                        className={
                          'btn-icon pl-filter-button' + (filters || category || tag || planned ? ' active' : '')
                        }
                        aria-label="Orte filtern"
                        aria-expanded={filters}
                        onClick={() => setFilters(!filters)}
                      >
                        <SlidersHorizontal size={17} />
                      </button>
                    </div>
                    {filters && (
                      <div className="pl-filters">
                        <label>
                          Kategorie
                          <select
                            aria-label="Kategorie"
                            value={category}
                            onChange={(e) => {
                              dismiss()
                              setCategory(e.target.value)
                            }}
                          >
                            <option value="">Alle Kategorien</option>
                            {categories.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Tag
                          <select
                            aria-label="Tag"
                            value={tag}
                            onChange={(e) => {
                              dismiss()
                              setTag(e.target.value)
                            }}
                          >
                            <option value="">Alle Tags</option>
                            {tags.map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Planung
                          <select
                            aria-label="Planung"
                            value={planned}
                            onChange={(e) => {
                              dismiss()
                              setPlanned(e.target.value)
                            }}
                          >
                            <option value="">Alle Orte</option>
                            <option value="yes">Bereits eingeplant</option>
                            <option value="no">Noch offen</option>
                            <option value="visited">Besucht</option>
                            <option value="unplaced">Ohne Position</option>
                          </select>
                        </label>
                      </div>
                    )}
                    {hasFilters && (
                      <div className="pl-match-summary">
                        <span role="status">
                          {filtered.length} von {data.places.length} Orten
                        </span>
                        <button className="text-link" onClick={reset}>
                          <X size={14} /> Filter zurücksetzen
                        </button>
                      </div>
                    )}
                    <div className="pl-items" aria-label="Gespeicherte Orte">
                      {filtered.map((p) => (
                        <div
                          className="pl-collection-row"
                          key={p.id}
                          onContextMenu={(event) => quick.open(event, actions(p), p.title)}
                        >
                          <button
                            className="pl-item"
                            aria-pressed={selected === p.id}
                            onClick={() => showPlace(p)}
                          >
                            <span className="pl-item-symbol">
                              <PlaceGlyph value={p.icon} type={p.icon_type} icons={icons} />
                            </span>
                            <span>
                              <strong>{p.title}</strong>
                              <small>
                                {p.category}
                                {visited.has(p.id) ? ' · Besucht' : used.has(p.id) ? ' · Eingeplant' : ''}
                                {p.lat === null && ' · Ohne Position'}
                              </small>
                            </span>
                            {used.has(p.id) && <ChevronRight size={14} />}
                          </button>
                          {quick.button(actions(p), p.title)}
                          {!used.has(p.id) && (
                            <button
                              className="pl-add-visit"
                              title="Zur Route hinzufügen"
                              aria-label={p.title + ' zur Route hinzufügen'}
                              onClick={() => plan(p.id)}
                            >
                              <RouteIcon size={17} />
                              <Plus size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                      {!filtered.length && (
                        <div className="pl-empty">
                          <MapPin size={23} />
                          <p>
                            {data.places.length
                              ? 'Keine Orte für diese Auswahl.'
                              : 'Deine Sammlung ist noch leer.'}
                          </p>
                          {!data.places.length && (
                            <button className="text-link" onClick={() => switchSource('discover')}>
                              Orte entdecken
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <PlacesDiscovery
                    viewport={view}
                    results={results}
                    setResults={(items) => {
                      setResults(items)
                      if (!items.length) dismiss()
                    }}
                    provider={provider}
                    setProvider={setProvider}
                    open={showResult}
                    savedKeys={new Set(osmPlaces.keys())}
                  />
                )}
              </>
            )}
          </aside>
          <div id="places-map" className="pl-map-wrap" ref={mapWrap}>
            <PlacesMap
              places={visiblePlaces}
              results={mapResults}
              contextKey={JSON.stringify([source, mobileList, query, category, tag, planned])}
              icons={icons}
              selectedId={selected}
              focus={focus}
              onMove={setView}
              onPlaceContext={(event, place) => quick.open(event, actions(place), place.title)}
              onMapContext={(event, coords) =>
                quick.open(
                  event,
                  [
                    { label: 'Hier Ort anlegen', icon: MapPinPlus, onClick: () => pick(coords) },
                    {
                      label: 'Navigation starten',
                      icon: Navigation,
                      href: navUrl({ title: '', address: '', lat: coords[0], lon: coords[1] }),
                    },
                  ],
                  'Kartenpunkt',
                )
              }
              onPlace={(p) => (placing ? pick([p.lat!, p.lon!]) : showPlace(p, false))}
              onResult={(result) => (placing ? pick([result.lat, result.lon]) : showResult(result, false))}
              onClick={(coords) => {
                if (placing || (!compact && !hasDetail)) pick(coords)
                else dismiss()
              }}
              popup={
                point?.lat != null && point.lon != null
                  ? {
                      key: selectedPlace ? 'place/' + selectedPlace.id : 'geo/' + geoKey(candidate!),
                      coords: [point.lat, point.lon],
                      content: detail,
                    }
                  : null
              }
              onDismissPopup={dismiss}
              placing={!!placing}
            />
            {unplaced && (
              <section
                ref={card}
                tabIndex={-1}
                className="pl-unplaced-card"
                role="dialog"
                aria-label={unplaced.title}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !event.defaultPrevented) {
                    event.preventDefault()
                    closeUnplaced()
                  }
                }}
              >
                <button
                  className="btn-icon pl-card-close"
                  aria-label="Ortsdetails schließen"
                  onClick={closeUnplaced}
                >
                  <X size={16} />
                </button>
                {detail}
              </section>
            )}
            <div className="pl-map-tools">
              <MapSearch places={data.places} onOpen={() => { dismiss(); setPlacing(null) }}
                onShow={item => {
                  const saved = data.places.find(p => p.id === item.placeId)
                  if (saved) showPlace(saved)
                  else showResult(item)
                }} />
              <button
                className="pl-map-command"
                title="Alle sichtbaren Orte anzeigen"
                aria-label="Alle sichtbaren Orte anzeigen"
                onClick={() => {
                  dismiss()
                  setFocus({ overview: true })
                }}
              >
                <Crosshair size={17} />
              </button>
              <button
                className="pl-map-command"
                aria-label={fullscreen ? 'Vollbild beenden' : 'Karte im Vollbild öffnen'}
                title={fullscreen ? 'Vollbild beenden' : 'Karte im Vollbild öffnen'}
                ref={fullscreenButtonRef}
                aria-pressed={fullscreen}
                onClick={toggleFullscreen}
              >
                {fullscreen ? <Minimize size={17} /> : <Expand size={17} />}
              </button>
              <button
                className="pl-map-command"
                aria-label="Punkt auf Karte setzen"
                title="Punkt auf Karte setzen"
                aria-pressed={!!placing}
                onClick={() => {
                  dismiss()
                  setPlacing(placing ? null : {})
                  setMobileList(false)
                }}
              >
                <MapPinPlus size={17} />
              </button>
            </div>
            {placing && (
              <div className="pl-pick-notice" role="status">
                Position auf der Karte wählen
                <button aria-label="Platzieren abbrechen" onClick={() => setPlacing(null)}>
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        </div>
        {quick.menu}
        {remove && (
          <Modal title="Ort löschen?" busy={deleting} onClose={() => setRemove(null)}>
            {data.visits.some((v) => v.place_id === remove.id) ? (
              <>
                <p>
                  „{remove.title}“ ist in der Route eingeplant. Entferne zuerst die Besuche dieses Ortes aus der
                  Routenplanung.
                </p>
                <div className="actions">
                  <button className="btn btn-secondary" onClick={() => setRemove(null)}>
                    Schließen
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>„{remove.title}“ mit Titelbild und zugehörigen Ortsverknüpfungen aus dieser Reise löschen?</p>
                {deleteError && (
                  <p role="alert" className="rr-error">
                    {deleteError}
                  </p>
                )}
                <div className="actions">
                  <button className="btn btn-secondary" disabled={deleting} onClick={() => setRemove(null)}>
                    Abbrechen
                  </button>
                  <button className="btn btn-danger" disabled={deleting} onClick={() => void confirmDelete()}>
                    Ort löschen
                  </button>
                </div>
              </>
            )}
          </Modal>
        )}
      </section>
    </MapEditorContext.Provider>
  )
}
