import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { matchingPlaces } from './search'
import { Bookmark, Map as MapIcon, MapPin } from 'lucide-react'
import { api, type Place, type Stop, type TripData } from './shared'
import { EditorPanel } from './MapEditor'
import LocationPicker, { readCoordinates } from './LocationPicker'
import type { GeoResult } from './geoSearch'
import VisitPlaceSearch from './VisitPlaceSearch'
import { categoryIcon, placeCategories } from './PlaceSymbols'

type Coordinates = [number, number]
type VisitKind = Stop['kind']
interface Props {
  data: TripData
  placeId?: number
  visit?: Stop
  stageId?: number | null
  variantId?: number | null
  coordinates?: Coordinates
  initialResult?: GeoResult
  reload: () => Promise<void>
  notify: (message: string) => void
  onClose: () => void
}

function defaultKind(category?: string): VisitKind {
  if (category === 'Campingplatz' || category === 'Schlafplatz') return 'sleep'
  if (['Sehenswürdigkeit', 'Aussichtspunkt', 'Park', 'Berg'].includes(category ?? '')) return 'sight'
  return 'stop'
}

export default function VisitEditor({
  data,
  placeId,
  visit,
  coordinates,
  initialResult,
  stageId = null,
  variantId = null,
  reload,
  notify,
  onClose,
}: Props) {
  const form = useRef<HTMLFormElement>(null)
  const [mode, setMode] = useState<'existing' | 'new'>(
    coordinates || initialResult || (!placeId && !visit && data.places.length === 0) ? 'new' : 'existing',
  )
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(visit?.place_id ?? placeId ?? null)
  const selected = data.places.find((p) => p.id === selectedId)
  const [kind, setKind] = useState<VisitKind>(visit?.kind ?? defaultKind(selected?.category ?? initialResult?.category))
  const [name, setName] = useState(initialResult?.title ?? '')
  const [category, setCategory] = useState(initialResult?.category ?? 'Ort')
  const [address, setAddress] = useState(initialResult?.address ?? '')
  const [lat, setLat] = useState(String(initialResult?.lat ?? coordinates?.[0] ?? ''))
  const [lon, setLon] = useState(String(initialResult?.lon ?? coordinates?.[1] ?? ''))
  const [result, setResult] = useState<GeoResult | undefined>(initialResult)
  const [stage, setStage] = useState(visit?.stage_id ?? stageId)
  const [variant, setVariant] = useState(visit?.variant_id ?? variantId)
  const [position, setPosition] = useState(visit ? 'keep' : 'last')
  const [date, setDate] = useState(visit?.date ?? '')
  const [time, setTime] = useState(visit?.time ?? '')
  const [endDate, setEndDate] = useState(visit?.end_date ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const lock = useRef(false)
  const fixedPlace = Boolean(visit || placeId)
  const currentStage = data.stages.find((item) => item.id === stage)
  const otherVisits = data.stops
    .filter((s) => !s.saved && s.id !== visit?.id)
    .sort((a, b) => a.position - b.position || a.id - b.id)
  const siblings = otherVisits.filter(
    (s) => s.stage_id === stage && (!variant || !s.variant_id || s.variant_id === variant),
  )
  const choosing = !fixedPlace && mode === 'existing' && !selected
  const mappedPlaces = useMemo(
    () => (choosing && query.trim() ? matchingPlaces(data.places, query) : data.places),
    [choosing, query, data.places],
  )
  useLayoutEffect(() => {
    if (fixedPlace) return
    const panel = form.current?.closest('.map-editor')
    if (panel) panel.scrollTop = 0
    if (window.matchMedia('(pointer: fine)').matches) {
      form.current
        ?.querySelector<HTMLElement>(
          selectedId ? '.visit-schedule select' : mode === 'new' ? '.location-search input' : '.visit-query input',
        )
        ?.focus({ preventScroll: true })
    }
  }, [mode, selectedId, fixedPlace])
  function choose(place: Place) {
    setMode('existing')
    setSelectedId(place.id)
    setKind(defaultKind(place.category))
    setError('')
  }
  function chooseMode(next: typeof mode) {
    setMode(next)
    setSelectedId(null)
    setKind(defaultKind(next === 'new' ? category : undefined))
    setError('')
  }
  function createPlace() {
    if (!name) setName(query.trim().slice(0, 250))
    chooseMode('new')
  }
  function setLocation(latitude: string, longitude: string, item?: GeoResult) {
    if (mode !== 'new') chooseMode('new')
    setLat(latitude)
    setLon(longitude)
    setResult(item)
    setError('')
    if (item) {
      if (!name.trim() || name === result?.title || name === query.trim()) setName(item.title)
      setAddress(item.address)
      setCategory(item.category)
      setKind(defaultKind(item.category))
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current) return
    const point = readCoordinates(lat, lon)
    if (mode === 'new' && (!name.trim() || ((lat.trim() || lon.trim()) && !point))) {
      setError(!name.trim() ? 'Gib einen Ortsnamen ein.' : 'Prüfe die Koordinaten oder lass beide Felder leer.')
      return
    }
    if (mode === 'existing' && !selected) {
      setError('Wähle einen Ort aus der Sammlung.')
      return
    }
    if (kind === 'sleep' && endDate && (!date || endDate < date)) {
      setError('Für eine Übernachtung muss die Abreise am Anreisetag oder später liegen.')
      return
    }
    const orderedPosition =
      position === 'last' ? otherVisits.length : otherVisits.findIndex((s) => String(s.id) === position)
    const schedule = {
      kind,
      stage_id: stage,
      variant_id: stage ? variant : null,
      date: date || null,
      time: time || null,
      end_date: kind === 'sleep' ? endDate || null : null,
      ...(position !== 'keep' && orderedPosition >= 0 ? { position: orderedPosition } : {}),
    }
    const source =
      mode === 'new'
        ? {
            place: {
              title: name.trim(),
              category,
              icon_type: 'lucide',
              icon: categoryIcon(category),
              address: address.trim(),
              lat: point?.[0] ?? null,
              lon: point?.[1] ?? null,
              osm_type: result?.osm_type ?? null,
              osm_id: result?.osm_id ?? null,
            },
          }
        : { place_id: selectedId }
    lock.current = true
    setSaving(true)
    setError('')
    try {
      const path = '/api/trips/' + data.trip.id + '/visits'
      if (visit) await api(path + '/' + visit.id, 'PATCH', schedule)
      else await api(path, 'POST', { ...source, ...schedule })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Der Besuch konnte nicht gespeichert werden.')
      lock.current = false
      setSaving(false)
      return
    }
    try {
      await reload()
      notify(visit ? 'Besuch gespeichert.' : 'Besuch zur Route hinzugefügt.')
    } catch {
      notify('Besuch gespeichert. Die Ansicht konnte noch nicht aktualisiert werden.')
    }
    onClose()
  }
  return (
    <EditorPanel title={visit ? 'Besuch bearbeiten' : 'Zur Route hinzufügen'} busy={saving} onClose={onClose}>
      <form ref={form} className="rr-stop-form rr-visit-form" onSubmit={submit}>
        {!fixedPlace && !selected && data.places.length > 0 && (
          <div className="rr-tabs rr-visit-mode" role="group" aria-label="Ort wählen">
            <button
              type="button"
              aria-pressed={mode === 'existing'}
              className={mode === 'existing' ? 'active' : ''}
              onClick={() => chooseMode('existing')}
            >
              <Bookmark size={16} /> Sammlung
            </button>
            <button
              type="button"
              aria-pressed={mode === 'new'}
              className={mode === 'new' ? 'active' : ''}
              onClick={() => chooseMode('new')}
            >
              <MapIcon size={16} /> Suche & Karte
            </button>
          </div>
        )}
        <LocationPicker
          lat={lat}
          lon={lon}
          onChange={setLocation}
          places={mappedPlaces}
          selectedId={selectedId}
          onSelectPlace={choose}
          onlyMap={mode === 'existing'}
          disabled={saving}
          searchHint={address || name || query}
        />
        {fixedPlace || selected ? (
          <div className="rr-visit-place">
            <MapPin size={19} />
            <div>
              <strong>{selected?.title ?? visit?.title}</strong>
              <small>{[selected?.category, selected?.address].filter(Boolean).join(' · ')}</small>
            </div>
            {!fixedPlace && (
              <button type="button" className="text-link" onClick={() => chooseMode('existing')}>
                Ort ändern
              </button>
            )}
          </div>
        ) : choosing ? (
          <VisitPlaceSearch
            data={data}
            query={query}
            onQuery={setQuery}
            onChoose={choose}
            onCreate={createPlace}
          />
        ) : (
          <>
            <div className="rr-form-pair">
              <label className="field">
                Name des Ortes
                <input
                  required
                  maxLength={250}
                  placeholder="z. B. Stellplatz am See"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="field">
                Kategorie
                <select
                  aria-label="Kategorie"
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value)
                    setKind(defaultKind(e.target.value))
                  }}
                >
                  {[...new Set([...placeCategories, category])].map((cat) => (
                    <option key={cat}>{cat}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              Adresse (optional)
              <input value={address} maxLength={500} onChange={(e) => setAddress(e.target.value)} />
            </label>
            <small className="visit-note">Neue Orte werden auch auf deiner Ortekarte gespeichert.</small>
          </>
        )}
        {!choosing && (
          <div className="visit-schedule">
            <h3>In die Route einplanen</h3>
            {data.stages.length > 0 && (
              <div className="rr-form-pair">
                <label className="field">
                  Etappe
                  <select
                    aria-label="Etappe"
                    value={stage ?? ''}
                    onChange={(e) => {
                      const next = data.stages.find((s) => s.id === Number(e.target.value))
                      setStage(next?.id ?? null)
                      setVariant(next?.active_variant_id ?? null)
                      setPosition('last')
                    }}
                  >
                    <option value="">Ohne Etappe</option>
                    {data.stages.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!!currentStage?.variants.length && (
                  <label className="field">
                    Variante
                    <select
                      aria-label="Variante"
                      value={variant ?? ''}
                      onChange={(e) => {
                        setVariant(e.target.value ? Number(e.target.value) : null)
                        setPosition('last')
                      }}
                    >
                      <option value="">Alle Varianten</option>
                      {currentStage.variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            <div className="rr-form-pair">
              <label className="field">
                Art des Besuchs
                <select
                  aria-label="Art des Besuchs"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as VisitKind)}
                >
                  <option value="stop">Zwischenstopp</option>
                  <option value="sight">Besichtigung</option>
                  <option value="sleep">Übernachtung</option>
                </select>
              </label>
              <label className="field">
                Position
                <select aria-label="Position" value={position} onChange={(e) => setPosition(e.target.value)}>
                  {visit && <option value="keep">Bisherige Position</option>}
                  {siblings.map((s, i) => (
                    <option value={s.id} key={s.id}>
                      Vor {i + 1}. {s.title}
                    </option>
                  ))}
                  <option value="last">Am Ende</option>
                </select>
              </label>
            </div>
            <div className="rr-form-pair">
              <label className="field">
                {kind === 'sleep' ? 'Anreise' : 'Datum'}
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label className="field">
                Uhrzeit
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
            </div>
            {kind === 'sleep' && (
              <label className="field">
                Abreise
                <input
                  type="date"
                  min={date || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>
            )}
            <small className="visit-note">Ohne Datum und Uhrzeit zählt nur die Reihenfolge.</small>
          </div>
        )}
        {error && (
          <p className="rr-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" disabled={saving} className="btn btn-secondary" onClick={onClose}>
            Abbrechen
          </button>
          {choosing ? (
            <button type="button" className="btn btn-primary" onClick={createPlace}>
              <MapPin size={16} /> Neuer Ort
            </button>
          ) : (
            <button disabled={saving} className="btn btn-primary">
              {saving ? 'Speichert …' : visit ? 'Besuch speichern' : 'Besuch hinzufügen'}
            </button>
          )}
        </div>
      </form>
    </EditorPanel>
  )
}
