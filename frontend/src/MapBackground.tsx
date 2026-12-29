import { useEffect, useRef, useState } from 'react'
import * as L from 'leaflet'
import { Check, Layers, Map as MapIcon, Satellite, X } from 'lucide-react'
import './map-background.css'

const styles = [
  { id: 'street', label: 'Karte', hint: 'Straßen und Wege', icon: MapIcon },
  { id: 'satellite', label: 'Satellit', hint: 'Satellitenbild ohne Beschriftung', icon: Satellite },
  { id: 'hybrid', label: 'Kombi', hint: 'Satellit mit Straßen und Namen', icon: Layers },
] as const
type Style = typeof styles[number]['id']
const preference = 'road-runner.map-style'
const eox = 'https://tiles.maps.eox.at/wmts/1.0.0/'
const credit = (url: string, text: string) => '<a href="' + url + '" target="_blank" rel="noreferrer">' + text + '</a>'
const osm = '© ' + credit('https://www.openstreetmap.org/copyright', 'OpenStreetMap-Mitwirkende')
const imagery = credit('https://cloudless.eox.at/', 'EOxCloudless') + ' by ' +
  credit('https://eox.at/', 'EOX IT Services GmbH') + ' (Contains modified Copernicus Sentinel data 2025) · ' +
  credit('https://creativecommons.org/licenses/by-nc-sa/4.0/', 'CC BY-NC-SA 4.0') + ' · ' +
  credit('https://maps.eox.at/', 'EOX::Maps')
const labels = osm + ', Rendering © ' + credit('https://eox.at/', 'EOX') +
  ' & ' + credit('https://github.com/mapserver/basemaps', 'MapServer')

function readStyle(): Style {
  try {
    const saved = localStorage.getItem(preference)
    if (saved === 'satellite' || saved === 'hybrid') return saved
  } catch { /* Browser storage is optional. */ }
  return 'street'
}

// Keep the base layer when switching between satellite and hybrid. A failed
// label request must not hide a working satellite image, or vice versa.
function useTiles(map: L.Map, kind: 'street' | 'satellite' | 'labels' | null) {
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    setUnavailable(false)
    if (!kind) return
    const layer = kind === 'street'
      ? L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: osm })
      : L.tileLayer(eox + (kind === 'labels'
          ? 'overlay_bright_3857/default/g/{z}/{y}/{x}.png'
          : 's2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg'), {
          maxNativeZoom: 14, maxZoom: 19, zIndex: kind === 'labels' ? 2 : 1,
          attribution: kind === 'labels' ? labels : imagery,
        })
    layer.on('tileload', () => setUnavailable(false))
    layer.on('load', () => setUnavailable(!layer.getContainer()?.querySelector('.leaflet-tile-loaded')))
    layer.addTo(map)
    return () => { layer.remove() }
  }, [map, kind])
  return unavailable
}

export default function MapBackground({ map, selectable = true }: { map: L.Map; selectable?: boolean }) {
  const [style, setStyle] = useState<Style>(() => selectable ? readStyle() : 'street')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const missing = useTiles(map, style === 'street' ? 'street' : 'satellite')
  const missingLabels = useTiles(map, style === 'hybrid' ? 'labels' : null)
  function choose(next: Style) {
    setStyle(next)
    try { localStorage.setItem(preference, next) } catch { /* Only remember for this map. */ }
    close()
  }
  function close() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  return (
    <>
      {open && <div className="map-style-backdrop" onMouseDown={event => event.preventDefault()} onClick={close} />}
      {selectable && (
        <div className={'map-style' + (open ? ' is-open' : '')} data-style={style}
          onKeyDown={event => {
            if (open && event.key === 'Escape') {
              event.preventDefault()
              close()
            }
          }}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
          <button type="button" className="map-style-trigger" ref={trigger} title="Kartenstil"
            aria-label="Kartenstil" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <X size={18} /> : <Layers size={18} />}
          </button>
          {open && (
            <div className="map-style-menu" role="group" aria-label="Kartenstil wählen">
              {styles.map(({ id, label, hint, icon: Icon }) => (
                <button type="button" key={id} aria-label={label} aria-pressed={style === id} onClick={() => choose(id)}>
                  <Icon size={19} />
                  <span>{label}<small>{hint}</small></span>
                  {style === id && <Check size={17} />}
                </button>
              ))}
              <small>Satellitenbilder von 2025 · ca. 10 m pro Pixel · nur für nichtkommerzielle Nutzung</small>
            </div>
          )}
        </div>
      )}
      {(missing || missingLabels) && (
        <div className="map-tile-warning" role="status">
          {missing ? (style === 'street' ? 'Kartenhintergrund nicht erreichbar' : 'Satellitenbild nicht erreichbar')
            : 'Beschriftung nicht erreichbar'}
          {style !== 'street' && <button className="text-link" onClick={() => choose('street')}>Zur Karte</button>}
        </div>
      )}
    </>
  )
}
