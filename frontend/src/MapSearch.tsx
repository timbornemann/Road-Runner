import { useContext, useMemo, useRef, useState, useEffect, type FormEvent } from 'react'
import { ArrowRight, Bookmark, MapPin, Search, X } from 'lucide-react'
import { MapEditorContext } from './MapEditor'
import { matchingPlaces } from './search'
import { geoKey, queryPoints, searchParams, type GeoResult } from './geoSearch'
import type { Place } from './shared'
import './map-search.css'

export type MapHit = GeoResult & { placeId?: number }

interface Props {
  places: Place[]
  onOpen: () => void
  onShow: (item: MapHit) => void
}

function savedHit(place: Place): MapHit | null {
  const { title, lat, lon, category, address, osm_type, osm_id } = place
  return lat == null || lon == null ? null : { title, lat, lon, category, address, osm_type, osm_id, placeId: place.id }
}

export default function MapSearch({ places, onOpen, onShow }: Props) {
  const map = useContext(MapEditorContext)?.map
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GeoResult[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const term = query.trim()
  const hits = useMemo(() => {
    if (!term) return []
    const saved = matchingPlaces(places, term).map(savedHit).filter(p => p !== null).slice(0, 5)
    const keys = new Map(saved.map(item => [geoKey(item), item]))
    for (const result of results) {
      const key = geoKey(result)
      const existing = result.osm_id && places.find(p => p.osm_type === result.osm_type && p.osm_id === result.osm_id)
      if (!keys.has(key)) keys.set(key, (existing && savedHit(existing)) || result)
    }
    return [...keys.values()]
  }, [term, places, results])
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (!open) return
    // The map and the list remain separate workspaces, including in the mobile switcher.
    function outside(event: Event) {
      if (event.target instanceof Node && !panel.current?.contains(event.target)) {
        request.current?.abort()
        setBusy(false)
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])
  function cancel() {
    request.current?.abort()
    setBusy(false)
  }
  function close(focus = true) {
    cancel()
    setOpen(false)
    if (focus) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  async function search(event: FormEvent) {
    event.preventDefault()
    if (term.length < 2 || busy) return
    const center = map?.getCenter().wrap()
    const params = searchParams(term, center && { lat: center.lat, lon: center.lng })
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setStatus('')
    setResults([])
    try {
      const data = await queryPoints('search', params, controller.signal)
      if (controller.signal.aborted) return
      setResults(data.items)
      if (!data.items.length) setStatus('Keine Online-Treffer. Versuche es mit einem anderen Ortsnamen.')
      if (window.matchMedia('(pointer: coarse)').matches) input.current?.blur()
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof TypeError ? 'Die Online-Suche ist gerade nicht erreichbar.' : (error as Error).message)
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="map-search" onKeyDown={event => {
      if (!open || event.nativeEvent.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const rows = Array.from(list.current?.querySelectorAll('button') ?? [])
        const current = rows.indexOf(document.activeElement as HTMLButtonElement)
        const next = event.key === 'ArrowDown' ? Math.min(current + 1, rows.length - 1) : current - 1
        const target = rows[next] ?? input.current
        target?.focus()
      }
    }}>
      <button ref={trigger} className="map-search-trigger" type="button" aria-label="Ort suchen"
        title="Ort suchen" aria-expanded={open} onClick={() => {
          onOpen()
          setOpen(true)
        }}>
        <Search size={17} /><span>Ort suchen</span>
      </button>
      {open && (
        <div className="map-search-panel" ref={panel} onClick={event => { if (event.target === event.currentTarget) close() }}>
          <div className="map-search-box">
            <form role="search" aria-label="Ort auf der Karte suchen" onSubmit={search}>
              <input ref={input} autoFocus type="search" autoComplete="off" maxLength={200} enterKeyHint="search"
                placeholder="Ort oder Adresse" aria-label="Ort oder Adresse suchen" value={query}
                onChange={event => {
                  cancel()
                  setQuery(event.target.value)
                  setResults([])
                  setStatus('')
                }} />
              <button type="submit" disabled={term.length < 2 || busy} aria-label="Online suchen" title="Online suchen">
                <Search size={18} />
              </button>
              <button type="button" aria-label="Ortssuche schließen" onClick={() => close()}><X size={18} /></button>
            </form>
            <div className="map-search-results" ref={list}>
              <p role="status">{busy ? 'Suche läuft …' : status || (hits.length
                ? 'Auf der Karte ansehen · ' + hits.length + (hits.length === 1 ? ' Ort' : ' Orte')
                : 'Orte ansehen, ohne sie zu speichern. Mit Enter online suchen.')}</p>
              {hits.map(hit => (
                <button key={geoKey(hit)} type="button" onClick={() => {
                  close(false)
                  onShow(hit)
                }}>
                  {hit.placeId ? <Bookmark size={17} /> : <MapPin size={17} />}
                  <span><strong>{hit.title}</strong>
                    <small>{[hit.placeId ? 'Gespeichert' : hit.category, hit.address].filter(Boolean).join(' · ')}</small>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
              {results.length > 0 && <p>Photon · <a href="https://www.openstreetmap.org/copyright"
                target="_blank" rel="noreferrer">© OpenStreetMap-Mitwirkende</a></p>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
