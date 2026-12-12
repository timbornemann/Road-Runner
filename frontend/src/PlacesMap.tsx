import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ChevronRight, Layers3, MapPin } from 'lucide-react'
import type { Place } from './shared'
import { categoryIcon, iconBody, type PlaceIcons, type SymbolType } from './PlaceSymbols'
import MapPointPopup from './MapPointPopup'
import { useEditorMap } from './MapEditor'

export interface GeoResult {
  title: string
  address: string
  lat: number
  lon: number
  category: string
  osm_type: 'node' | 'way' | 'relation' | null
  osm_id: number | null
}
export interface Viewport {
  north: number
  south: number
  east: number
  west: number
  lat: number
  lon: number
}
export const geoKey = (r: GeoResult) =>
  r.osm_type && r.osm_id ? r.osm_type + '/' + r.osm_id : r.title + '/' + r.lat + '/' + r.lon
export type Focus = { coords: [number, number] } | { overview: true }
interface Props {
  places: Place[]
  overviewPlaces?: Place[]
  groupNearby?: boolean
  results: GeoResult[]
  focus: Focus | null
  contextKey: string
  selectedId?: number
  icons: PlaceIcons
  onPlace: (place: Place) => void
  onPlaceContext?: (event: MouseEvent, place: Place) => void
  onMapContext?: (event: MouseEvent, point: [number, number]) => void
  onResult: (r: GeoResult) => void
  onClick: (coords: [number, number]) => void
  onMove: (view: Viewport) => void
  placing: boolean
  popup: { key: string; coords: [number, number]; content: ReactNode } | null
  onDismissPopup: () => void
}
interface Point {
  lat: number
  lon: number
  title: string
  detail: string
  type: SymbolType
  value: string
  style: string
  select: () => void
  place?: Place
}
const markerSize = () => window.matchMedia('(pointer: coarse)').matches ? 44 : 34

// Keep one clickable anchor per group. Search adjacent cells as well so that pins
// on opposite sides of a cell boundary cannot cover each other.
function groupOverlaps(positions: Map<string, Point[]>, zoom: number) {
  const size = markerSize() + 4
  const cells = new Map<string, { pixel: L.Point; items: Point[] }>()
  const groups = new Map<string, Point[]>()
  const priority = (items: Point[]) => Number(items.some((item) => item.style !== 'owned'))
  const ordered = [...positions].sort((a, b) => priority(b[1]) - priority(a[1]))
  for (const [key, items] of ordered) {
    const point = items[0]
    const pixel = L.CRS.EPSG3857.latLngToPoint(L.latLng(point.lat, point.lon), zoom).round()
    const x = Math.floor(pixel.x / size), y = Math.floor(pixel.y / size)
    let nearest: Point[] | undefined
    let distance = Infinity
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        const cell = cells.get(i + ',' + j)
        if (!cell || Math.abs(cell.pixel.x - pixel.x) >= size || Math.abs(cell.pixel.y - pixel.y) >= size) continue
        const delta = cell.pixel.distanceTo(pixel)
        if (delta < distance) {
          nearest = cell.items
          distance = delta
        }
      }
    }
    if (nearest) nearest.push(...items)
    else {
      cells.set(x + ',' + y, { pixel, items })
      groups.set(key, items)
    }
  }
  return groups
}

function pin(type: SymbolType, value: string, icons: PlaceIcons, variant: string, count: number) {
  const inner = document.createElement('span')
  inner.className = 'pl-pin ' + variant
  if (type === 'emoji') inner.textContent = value
  else {
    const body = iconBody(icons, value)
    if (body) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('width', '18')
      svg.setAttribute('height', '18')
      svg.innerHTML = body
      inner.append(svg)
    } else inner.textContent = '●'
  }
  if (count > 1) {
    const badge = document.createElement('b')
    badge.className = 'pl-cluster-count'
    badge.textContent = String(count)
    inner.append(badge)
  }
  const size = markerSize()
  return L.divIcon({
    html: inner, className: 'pl-marker', iconSize: [size, size], iconAnchor: [size / 2, size / 2 + 14],
  })
}
function overview(map: L.Map, places: Place[], grouped = false) {
  const points = places.flatMap((p) =>
    p.lat !== null && p.lon !== null ? [[p.lat, p.lon] as [number, number]] : [],
  )
  if (points.length) {
    const padding: L.PointTuple = grouped ? [68, 80] : [36, 36]
    map.fitBounds(L.latLngBounds(points), { padding, maxZoom: 13, animate: false })
  } else map.setView([51, 10], 5, { animate: false })
}
export default function PlacesMap(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<L.Map | null>(null)
  const editing = useEditorMap(map)
  const [tilesMissing, setTilesMissing] = useState(false)
  useEffect(() => {
    if (!host.current) return
    const map = L.map(host.current, { zoomControl: false, minZoom: 2, worldCopyJump: true })
    setMap(map)
    overview(map, props.places)
    L.control
      .zoom({ position: 'topright', zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' })
      .addTo(map)
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap-Mitwirkende</a>',
    }).addTo(map)
    map.attributionControl.setPrefix(false)
    tiles.on('load tileerror', () => setTilesMissing(!host.current?.querySelector('.leaflet-tile-loaded')))
    tiles.on('tileload', () => setTilesMissing(false))
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(host.current)
    return () => {
      observer.disconnect()
      map.remove()
    }
  }, [])
  return (
    <div className={'pl-map' + (props.placing || editing ? ' placing' : '')}>
      <div className="pl-map-surface" ref={host} aria-label="Ortekarte mit gespeicherten Orten und Suchtreffern" />
      {map && !editing && <PlacesLayer map={map} {...props} />}
      {tilesMissing && (
        <span className="pl-tile-status" role="status">
          <Layers3 size={14} /> Kartenhintergrund nicht erreichbar
        </span>
      )}
    </div>
  )
}

export function PlacesLayer({ map, ...props }: Props & { map: L.Map }) {
  const [groupZoom, setGroupZoom] = useState(map.getZoom())
  const groupRef = useRef<L.LayerGroup | null>(null)
  const markers = useRef(new Map<string, L.Marker>())
  const [stack, setStack] = useState<string | null>(null)
  const stackRef = useRef<string | null>(null)
  stackRef.current = stack
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    groupRef.current = L.layerGroup().addTo(map)
    function view() {
      if (latest.current.groupNearby) setGroupZoom(map.getZoom())
      const b = map.getBounds(),
        center = map.getCenter().wrap()
      latest.current.onMove({
        north: b.getNorth(),
        south: b.getSouth(),
        west: b.getWest(),
        east: b.getEast(),
        lat: center.lat,
        lon: center.lng,
      })
    }
    map.on('moveend zoomend resize', view)
    function click(e: L.LeafletMouseEvent) {
      if (!latest.current.placing && (latest.current.popup || stackRef.current)) {
        latest.current.onDismissPopup()
        setStack(null)
        return
      }
      const point = e.latlng.wrap()
      latest.current.onClick([Number(point.lat.toFixed(6)), Number(point.lng.toFixed(6))])
    }
    function context(e: L.LeafletMouseEvent) {
      const point = e.latlng.wrap()
      latest.current.onMapContext?.(e.originalEvent, [Number(point.lat.toFixed(6)), Number(point.lng.toFixed(6))])
    }
    map.on('click', click)
    if (latest.current.onMapContext) map.on('contextmenu', context)
    view()
    return () => {
      map.off('click', click)
      map.off('contextmenu', context)
      map.off('moveend zoomend resize', view)
      groupRef.current?.remove()
      groupRef.current = null
      markers.current.clear()
    }
  }, [map])
  const positions = useMemo(() => {
    const positions = new Map<string, Point[]>()
    function add(point: Point) {
      const key = point.lat + ',' + point.lon
      const points = positions.get(key)
      if (points) points.push(point)
      else positions.set(key, [point])
    }
    props.places.forEach((p) => {
      if (p.lat !== null && p.lon !== null)
        add({
          lat: p.lat,
          lon: p.lon,
          title: p.title,
          detail: [p.category, p.address].filter(Boolean).join(' · '),
          place: p,
          type: p.icon_type,
          value: p.icon,
          style: p.id === props.selectedId ? 'selected' : 'owned',
          select: () => latest.current.onPlace(p),
        })
    })
    props.results.forEach((r) =>
      add({
        lat: r.lat,
        lon: r.lon,
        title: r.title,
        detail: [r.category, r.address].filter(Boolean).join(' · '),
        type: 'lucide',
        value: categoryIcon(r.category),
        style: props.popup?.key === 'geo/' + geoKey(r) ? 'selected' : 'external',
        select: () => latest.current.onResult(r),
      }),
    )
    return props.groupNearby && groupZoom !== null ? groupOverlaps(positions, groupZoom) : positions
  }, [props.places, props.results, props.selectedId, props.popup?.key, props.groupNearby, groupZoom])
  useEffect(() => {
    const group = groupRef.current
    if (!group) return
    group.clearLayers()
    markers.current.clear()
    positions.forEach((points, key) => {
      const front = points.find((p) => p.style === 'selected') ?? points[0]
      const name = points.length === 1 ? front.title
        : points.length + (props.groupNearby ? ' Orte in der Nähe' : ' Orte an dieser Position')
      const tooltip = document.createElement('span')
      tooltip.textContent = name
      const marker = L.marker([front.lat, front.lon], {
        title: name,
        alt: name,
        icon: pin(front.type, front.value, props.icons, front.style, points.length),
        zIndexOffset: front.style === 'selected' ? 2000 : front.style === 'owned' ? 1000 : 0,
      })
        .addTo(group)
        .bindTooltip(tooltip, { direction: 'top', offset: [0, -23] })
      markers.current.set(key, marker)
      function activate() {
        marker.closeTooltip()
        if (latest.current.placing) {
          latest.current.onClick([front.lat, front.lon])
        } else if (points.length === 1) {
          setStack(null)
          front.select()
        } else {
          latest.current.onDismissPopup()
          setStack(key)
        }
      }
      marker.on('click', activate)
      if (front.place && props.onPlaceContext) {
        marker.on('contextmenu', event => {
          if (points.length > 1) activate()
          else latest.current.onPlaceContext?.(event.originalEvent, front.place!)
        })
      }
      marker.getElement()?.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) activate()
      })
    })
  }, [positions, props.icons, props.groupNearby])
  useEffect(() => {
    setStack(null)
    if (!map || !props.focus) return
    const focus = props.focus
    function applyFocus() {
      if ('overview' in focus) {
        overview(map, latest.current.overviewPlaces ?? latest.current.places, latest.current.groupNearby)
        return
      }
      const coords = focus.coords
      map.setView(coords, Math.max(13, map.getZoom()), { animate: false })
      // Selecting the same list row again recenters the pin beneath its open card.
      // Let Leaflet fit the full card inside this new view, too.
      map.eachLayer((layer) => {
        if (layer instanceof L.Popup) layer.setLatLng(coords)
      })
    }
    // On phones the map can be hidden behind the list. Leaflet needs its actual size to fit the pins.
    if (map.getSize().x && map.getSize().y) applyFocus()
    else {
      map.once('resize', applyFocus)
      return () => { map.off('resize', applyFocus) }
    }
  }, [map, props.focus])
  useEffect(() => {
    setStack(null)
  }, [props.contextKey, props.placing, groupZoom])
  const choices = stack ? positions.get(stack) : undefined
  const choice = choices?.[0]
  const popup = props.popup ?? (choice && choices ? {
    key: 'stack/' + stack,
    coords: [choice.lat, choice.lon] as [number, number],
    content: (
      <div className="pl-popup-choices">
        <h2>{props.groupNearby ? 'Ort auswählen (' + choices.length + ')' : 'Orte an diesem Punkt'}</h2>
        {choices.map((point, index) => (
          <button key={index} type="button" onClick={() => { setStack(null); point.select() }}>
            <MapPin size={15} />
            <span>
              <strong>{point.title}</strong>
              <small>{point.detail}</small>
              {choices.some(other => other !== point && other.title === point.title && other.detail === point.detail)
                && <small>{point.lat.toFixed(5)}, {point.lon.toFixed(5)}</small>}
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
    ),
  } : null)
  function closePopup() {
    const markerKey = popup?.coords.join(',')
    setStack(null)
    latest.current.onDismissPopup()
    requestAnimationFrame(() => {
      const target = (markerKey && markers.current.get(markerKey)?.getElement()) || map.getContainer()
      target?.focus({ preventScroll: true })
    })
  }
  return popup ? (
    <MapPointPopup key={popup.key} map={map} coords={popup.coords} onClose={closePopup}
      label={props.popup ? 'Ortsdetails' : 'Ort auswählen'}>
      {popup.content}
    </MapPointPopup>
  ) : null
}
