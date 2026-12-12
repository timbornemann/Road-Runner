import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MapEditorContext } from './MapEditor'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Crosshair,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  X,
} from 'lucide-react'
import type { Place } from './shared'
import { usePlaceIcons } from './PlaceSymbols'
import { PlacesLayer, geoKey, type Focus, type GeoResult, type Viewport } from './PlacesMap'
import './places.css'
import './location-picker.css'

interface Props {
  lat: string
  lon: string
  onChange: (lat: string, lon: string, result?: GeoResult) => void
  searchHint?: string
  places?: Place[]
  onSelectPlace?: (place: Place) => void
  selectedId?: number | null
  onlyMap?: boolean
  disabled?: boolean
}

const noPlaces: Place[] = []

export function readCoordinates(lat: string, lon: string): [number, number] | null {
  if (!lat.trim() || !lon.trim()) return null
  const latitude = Number(lat.replace(',', '.'))
  const longitude = Number(lon.replace(',', '.'))
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? [latitude, longitude] : null
}

export default function LocationPicker({
  lat,
  lon,
  onChange,
  searchHint,
  places = noPlaces,
  onSelectPlace,
  selectedId,
  onlyMap,
  disabled,
}: Props) {
  const { icons } = usePlaceIcons()
  const mapId = useId()
  const input = useRef<HTMLInputElement>(null)
  const firstResult = useRef<HTMLButtonElement>(null)
  const viewport = useRef<Viewport | null>(null)
  const request = useRef<AbortController | null>(null)
  const [results, setResults] = useState<GeoResult[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState<string>()
  const hint = searchHint?.trim().slice(0, 200) ?? ''
  const term = query ?? hint
  const editor = useContext(MapEditorContext)
  const map = editor?.map
  const canSelect = !!onSelectPlace
  const savedSelected = canSelect && selectedId != null
  const pins = useMemo(() => {
    if (!canSelect) return noPlaces
    return savedSelected ? places.filter((p) => p.id === selectedId) : places
  }, [places, canSelect, savedSelected, selectedId])
  const latitude = savedSelected ? String(pins[0]?.lat ?? '') : lat
  const longitude = savedSelected ? String(pins[0]?.lon ?? '') : lon
  const coords = useMemo(() => readCoordinates(latitude, longitude), [latitude, longitude])
  const [focus, setFocus] = useState<Focus | null>(() =>
    coords ? { coords } : onSelectPlace ? { overview: true } : null,
  )
  const invalid = !!(lat.trim() || lon.trim()) && !coords
  const markers = useMemo<GeoResult[]>(() => {
    if (results.length) return results
    if (!coords || savedSelected) return []
    return [
      {
        title: 'Gewählte Position',
        lat: coords[0],
        lon: coords[1],
        address: '',
        category: 'Ort',
        osm_type: null,
        osm_id: null,
      },
    ]
  }, [coords, results, savedSelected])
  useEffect(() => () => request.current?.abort(), [])
  // Return to the original itinerary after looking up a distant place.
  useLayoutEffect(() => {
    if (!map) return
    const center = map.getCenter()
    const zoom = map.getZoom()
    return () => {
      if (map.getContainer().isConnected) map.setView(center, zoom, { animate: false })
    }
  }, [map])

  function resetResults() {
    request.current?.abort()
    setBusy(false)
    setResults([])
    setMessage('')
  }

  async function search() {
    const text = term.trim()
    if (text.length < 2 || busy) return
    resetResults()
    setQuery(text)
    setBusy(true)
    const controller = new AbortController()
    request.current = controller
    const params = new URLSearchParams({ q: text })
    if (viewport.current) {
      params.set('lat', String(viewport.current.lat))
      params.set('lon', String(viewport.current.lon))
    }
    try {
      const response = await fetch('/api/geo/search?' + params, { signal: controller.signal })
      const data = await response.json()
      if (controller.signal.aborted) return
      if (!response.ok) {
        setMessage(typeof data.detail === 'string' ? data.detail : 'Die Ortssuche ist gerade nicht erreichbar.')
        return
      }
      const items = Array.from(new Map((data.items as GeoResult[]).map((item) => [geoKey(item), item])).values())
      setResults(items)
      if (items.length) setFocus({ coords: [items[0].lat, items[0].lon] })
      if (!items.length) setMessage('Kein Treffer. Ergänze einen Ortsnamen oder wähle den Punkt auf der Karte.')
    } catch {
      if (!controller.signal.aborted)
        setMessage('Die Ortssuche ist offline. Du kannst Koordinaten direkt eingeben.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  useEffect(() => {
    if (onlyMap) {
      resetResults()
      setQuery(undefined)
    }
  }, [onlyMap])
  useEffect(() => {
    if (savedSelected && coords) setFocus({ coords })
    else if (onlyMap && places.length) setFocus({ overview: true })
  }, [savedSelected, coords, onlyMap, places])
  function position(point: [number, number], result?: GeoResult) {
    if (!result && coords && point[0] === coords[0] && point[1] === coords[1]) return
    resetResults()
    onChange(String(point[0]), String(point[1]), result)
  }
  function selectPlace(place: Place) {
    resetResults()
    onSelectPlace?.(place)
  }
  function savedPlace(item: GeoResult) {
    return onSelectPlace && item.osm_id && item.osm_type
      ? places.find((p) => p.osm_id === item.osm_id && p.osm_type === item.osm_type)
      : undefined
  }
  function choose(item: GeoResult) {
    const saved = savedPlace(item)
    const point: [number, number] = [item.lat, item.lon]
    if (saved) selectPlace(saved)
    else position(point, item)
    setQuery(searchHint === undefined ? item.title : undefined)
    setFocus({ coords: point })
    editor?.showForm()
  }

  function showMap() {
    if (coords && !results.length) setFocus({ coords })
    editor?.showMap()
    map?.getContainer().focus({ preventScroll: true })
  }
  const host = map?.getContainer().parentElement
  const layer =
    map &&
    host &&
    createPortal(
      <>
        <PlacesLayer
          map={map}
          places={pins}
          overviewPlaces={places}
          groupNearby
          results={markers}
          selectedId={selectedId ?? undefined}
          icons={icons}
          contextKey={mapId}
          focus={focus}
          onClick={(point) => {
            if (disabled || savedSelected) return
            position(point)
            editor?.showForm()
          }}
          onPlace={(place) => {
            if (disabled) return
            if (!savedSelected) selectPlace(place)
            editor?.showForm()
          }}
          onResult={(item) => {
            if (disabled) return
            if (results.length) choose(item)
            else editor?.showForm()
          }}
          onMove={(view) => {
            viewport.current = view
          }}
          placing={false}
          popup={null}
          onDismissPopup={() => {}}
        />
        <div className="editor-map-tools">
          <button
            type="button"
            className="pl-map-command"
            title="Gesamte Reise zeigen"
            aria-label="Gesamte Reise zeigen"
            onClick={() => setFocus({ overview: true })}
          >
            <MapIcon size={18} />
          </button>
          {coords && (
            <button
              type="button"
              className="pl-map-command"
              title="Position zentrieren"
              aria-label="Position zentrieren"
              onClick={() => setFocus({ coords })}
            >
              <LocateFixed size={18} />
            </button>
          )}
          <button type="button" className="btn btn-secondary editor-back" onClick={() => editor?.showForm()}>
            Zum Formular
          </button>
        </div>
        <p className="editor-map-hint">
          {savedSelected
            ? coords
              ? pins[0]?.title
              : 'Für diesen Ort sind keine Koordinaten gespeichert.'
            : results.length
              ? 'Suchtreffer oder Position auf der Karte wählen'
              : onSelectPlace
                ? 'Gespeicherten Ort wählen oder neuen Punkt setzen'
                : 'Auf die Karte tippen, um die Position zu ändern'}
        </p>
      </>,
      host,
    )
  return (
    <>
      {layer}
      <div className="location-picker" hidden={onlyMap} role="group" aria-label="Position auswählen">
        <div className="location-heading">
          <strong>Position</strong>
          <button type="button" className="location-action" onClick={showMap}>
            <MapIcon size={16} /> Auf Karte wählen
          </button>
        </div>
        <div className="location-search">
          <input
            ref={input}
            type="search"
            autoComplete="off"
            maxLength={200}
            enterKeyHint="search"
            aria-label="Ort oder Adresse online suchen"
            placeholder="Ort oder Adresse"
            value={term}
            onChange={(e) => {
              resetResults()
              setQuery(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') {
                e.preventDefault()
                void search()
              }
              if (e.key === 'ArrowDown' && firstResult.current) {
                e.preventDefault()
                firstResult.current.focus()
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            aria-label="Online suchen"
            disabled={busy || term.trim().length < 2}
            onClick={() => void search()}
          >
            <Search size={17} /> <span>Online suchen</span>
          </button>
        </div>
        {hint && term !== hint && (
          <button
            type="button"
            className="location-action location-hint"
            onClick={() => {
              resetResults()
              setQuery(undefined)
              input.current?.focus()
            }}
          >
            <span>„{hint}“ übernehmen</span>
          </button>
        )}
        <div role="status" className="location-status">
          {busy ? 'Suche läuft …' : results.length ? results.length + ' Treffer von Photon' : message}
        </div>
        {results.length > 0 && (
          <>
            <div className="location-results" role="group" aria-label="Suchergebnisse">
              {results.map((item, index) => (
                <button
                  type="button"
                  key={geoKey(item)}
                  ref={index === 0 ? firstResult : undefined}
                  onClick={() => choose(item)}
                >
                  <MapPin size={17} />
                  <span>
                    <strong>{item.title}</strong>
                    <small>{[item.category, item.address].filter(Boolean).join(' · ')}</small>
                  </span>
                  {savedPlace(item) ? (
                    <Check size={18} aria-label="Bereits gespeichert" />
                  ) : (
                    <ChevronRight size={17} />
                  )}
                </button>
              ))}
            </div>
            <div className="location-heading">
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap-Mitwirkende
              </a>
              <button
                type="button"
                className="location-action"
                aria-label="Suchergebnisse schließen"
                onClick={() => {
                  resetResults()
                  input.current?.focus()
                }}
              >
                <X size={15} /> Schließen
              </button>
            </div>
          </>
        )}
        <details className="location-coordinates">
          <summary>
            <Crosshair size={16} /> Koordinaten
            <span aria-live="polite">
              {coords ? coords.map((n) => n.toFixed(5)).join(', ') : invalid ? 'Prüfen' : 'Eingeben'}
            </span>
            <ChevronDown size={16} />
          </summary>
          <div className="location-pair">
            <label className="field">
              Breitengrad
              <input
                aria-label="Breitengrad"
                inputMode="decimal"
                placeholder="z. B. 52.52"
                value={lat}
                onChange={(e) => onChange(e.target.value.replace(',', '.'), lon)}
              />
            </label>
            <label className="field">
              Längengrad
              <input
                aria-label="Längengrad"
                inputMode="decimal"
                placeholder="z. B. 13.41"
                value={lon}
                onChange={(e) => onChange(lat, e.target.value.replace(',', '.'))}
              />
            </label>
          </div>
          {(lat || lon) && (
            <div className="location-heading">
              <button type="button" className="location-action" onClick={() => onChange('', '')}>
                <X size={16} /> Entfernen
              </button>
              {coords && (
                <button type="button" className="location-action" onClick={showMap}>
                  <LocateFixed size={16} /> Auf Karte zeigen
                </button>
              )}
            </div>
          )}
        </details>
        {invalid && (
          <small className="location-invalid">
            Gib beide Werte an. Breitengrad von −90 bis 90, Längengrad von −180 bis 180.
          </small>
        )}
      </div>
    </>
  )
}
