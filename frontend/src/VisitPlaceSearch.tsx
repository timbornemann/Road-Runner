import { useId, useMemo, useRef, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { PlaceGlyph, usePlaceIcons } from './PlaceSymbols'
import { matchingPlaces, searchKey } from './search'
import type { Place, TripData } from './shared'

interface Props {
  data: TripData
  query: string
  onQuery: (query: string) => void
  onChoose: (place: Place) => void
  onCreate: () => void
}

export default function VisitPlaceSearch({ data, query, onQuery, onChoose, onCreate }: Props) {
  const { icons } = usePlaceIcons()
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(-1)
  const planned = useMemo(() => new Set(data.visits.map((v) => v.place_id)), [data.visits])
  const matches = useMemo(() => {
    const term = searchKey(query)
    const rank = (p: Place) => (searchKey(p.title).startsWith(term) ? 0 : 1)
    return matchingPlaces(data.places, query).sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Number(planned.has(a.id)) - Number(planned.has(b.id)) ||
        a.title.localeCompare(b.title, 'de'),
    )
  }, [data.places, query, planned])
  const selected = matches[active]

  return (
    <div className="visit-search">
      <label className="visit-query">
        <Search size={18} />
        <input
          type="search"
          role="combobox"
          aria-label="Ortsammlung durchsuchen"
          autoComplete="off"
          placeholder="Name, Adresse, Tag …"
          value={query}
          aria-expanded={matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={selected ? listId + '-' + selected.id : undefined}
          onChange={(event) => {
            onQuery(event.target.value)
            setActive(-1)
            if (list.current) list.current.scrollTop = 0
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') {
              event.preventDefault()
              if (matches.length) onChoose(selected ?? matches[0])
              else onCreate()
            } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && matches.length) {
              event.preventDefault()
              const next =
                event.key === 'ArrowDown'
                  ? (active + 1) % matches.length
                  : active <= 0
                    ? matches.length - 1
                    : active - 1
              setActive(next)
              list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
      </label>
      <small role="status">
        {matches.length
          ? matches.length +
            (matches.length === 1 ? ' Ort' : ' Orte') +
            (query ? ' gefunden' : ' in deiner Sammlung')
          : 'Keine passenden Orte in deiner Sammlung.'}
      </small>
      <div className="visit-results" ref={list} id={listId} role="listbox" aria-label="Gespeicherte Orte">
        {matches.map((place) => (
          <button
            type="button"
            role="option"
            aria-selected={place.id === selected?.id}
            key={place.id}
            id={listId + '-' + place.id}
            tabIndex={-1}
            onClick={() => onChoose(place)}
          >
            <span className="visit-symbol">
              <PlaceGlyph type={place.icon_type} value={place.icon} icons={icons} />
            </span>
            <span>
              <strong>{place.title}</strong>
              <small>{[place.category, place.address].filter(Boolean).join(' · ')}</small>
            </span>
            {planned.has(place.id) && <small className="visit-planned">Geplant</small>}
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
    </div>
  )
}
