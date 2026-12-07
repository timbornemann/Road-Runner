import { List, Map as MapIcon } from 'lucide-react'

interface Props {
  listLabel: string
  listId: string
  mapId: string
  listActive: boolean
  onChange: (list: boolean) => void
}

export default function MapPaneSwitcher({ listLabel, listId, mapId, listActive, onChange }: Props) {
  return (
    <div className="map-pane-switch" role="group" aria-label="Ansicht wechseln">
      <button type="button" aria-controls={listId} aria-pressed={listActive} onClick={() => onChange(true)}>
        <List size={17} /> {listLabel}
      </button>
      <button type="button" aria-controls={mapId} aria-pressed={!listActive} onClick={() => onChange(false)}>
        <MapIcon size={17} /> Karte
      </button>
    </div>
  )
}
