import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Search, Tag, X } from 'lucide-react'
import { searchKey } from '../search'
export { matchesSearch } from '../search'
import './list-search.css'

interface Props<T> {
  items: T[]
  title: (item: T) => string
  label: string
  placeholder: string
  query: string
  onQueryChange: (value: string) => void
}

function suggestionsFor<T extends { tags?: string[] }>(items: T[], query: string, title: (item: T) => string) {
  const key = searchKey(query)
  if (!key) return []
  const words = key.split(/\s+/)
  const suggestions = new Map<string, { label: string; tag: boolean; rank: number }>()

  function offer(label: string, tag: boolean) {
    const candidate = searchKey(label)
    if (!candidate || suggestions.has(candidate) || !words.every(word => candidate.includes(word))) return
    const rank = candidate.startsWith(key) ? 0 : candidate.includes(key) ? 1 : 2
    suggestions.set(candidate, { label, tag, rank })
  }

  for (const item of items) offer(title(item), false)
  for (const item of items) {
    for (const tag of item.tags ?? []) offer(tag, true)
  }
  return [...suggestions.values()]
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, 'de'))
    .slice(0, 6)
}

export default function ListSearch<T extends { tags?: string[] }>({
  items, query, onQueryChange, title, label, placeholder,
}: Props<T>) {
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const suggestions = useMemo(() => suggestionsFor(items, query, title), [items, query, title])
  const expanded = open && suggestions.length > 0
  const selected = expanded ? suggestions[active] : undefined

  function close() {
    setOpen(false)
    setActive(-1)
  }

  function choose(label: string) {
    onQueryChange(label)
    close()
  }

  function clear() {
    input.current?.focus()
    choose('')
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (selected) choose(selected.label)
      else close()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (expanded) close()
      else clear()
    } else if (suggestions.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      setOpen(true)
      const last = suggestions.length - 1
      const next = event.key === 'ArrowDown'
        ? (active >= last ? 0 : active + 1)
        : (active <= 0 ? last : active - 1)
      setActive(next)
      requestAnimationFrame(() => {
        document.getElementById(listId + '-' + next)?.scrollIntoView({ block: 'nearest' })
      })
    }
  }

  return (
    <div className="list-search">
      <Search size={18} aria-hidden="true" />
      <input
        ref={input}
        role="combobox"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="search"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={selected ? listId + '-' + active : undefined}
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={keyDown}
        onChange={event => {
          onQueryChange(event.target.value)
          setOpen(true)
          setActive(-1)
        }}
      />
      {query && (
        <button type="button" aria-label="Suche löschen" onClick={clear}>
          <X size={18} aria-hidden="true" />
        </button>
      )}
      {expanded && (
        <ul className="list-suggestions" id={listId} role="listbox" aria-label="Suchvorschläge">
          {suggestions.map(({ label, tag }, index) => {
            const Icon = tag ? Tag : Search
            return (
              <li
                key={label}
                id={listId + '-' + index}
                role="option"
                aria-selected={active === index}
                aria-label={label}
                onPointerDown={event => event.preventDefault()}
                onClick={() => choose(label)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
                {tag && <small>Tag</small>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
