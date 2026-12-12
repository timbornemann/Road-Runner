import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Search, ShoppingBag, Tag, X } from 'lucide-react'
import type { Purchase } from './context'
import './purchase-search.css'

interface Props {
  items: Purchase[]
  query: string
  onQueryChange: (value: string) => void
}

function searchKey(value: string) {
  return value.trim().normalize('NFC').toLocaleLowerCase('de')
    .replaceAll('ß', 'ss').replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue')
}

export function filterPurchases(items: Purchase[], query: string) {
  const key = searchKey(query)
  if (!key) return items
  const words = key.split(/\s+/)
  return items.filter(item => {
    const text = searchKey([item.title, ...item.tags, item.notes].join(' '))
    return words.every(word => text.includes(word))
  })
}

function suggestionsFor(items: Purchase[], query: string) {
  const key = searchKey(query)
  if (!key) return []
  const words = key.split(/\s+/)
  const suggestions = new Map<string, { label: string; tag: boolean; rank: number }>()

  function offer(label: string, tag: boolean) {
    const candidate = searchKey(label)
    if (suggestions.has(candidate) || !words.every(word => candidate.includes(word))) return
    const rank = candidate.startsWith(key) ? 0 : candidate.includes(key) ? 1 : 2
    suggestions.set(candidate, { label, tag, rank })
  }

  for (const item of items) offer(item.title, false)
  for (const item of items) {
    for (const tag of item.tags) offer(tag, true)
  }
  return [...suggestions.values()]
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, 'de'))
    .slice(0, 6)
}

export default function PurchaseSearch({ items, query, onQueryChange }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const suggestions = useMemo(() => suggestionsFor(items, query), [items, query])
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
    <div className="purchase-search">
      <Search size={18} aria-hidden="true" />
      <input
        ref={input}
        role="combobox"
        aria-label="Anschaffungen durchsuchen"
        placeholder="Artikel, Tags oder Notizen"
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
        <ul className="purchase-suggestions" id={listId} role="listbox" aria-label="Suchvorschläge">
          {suggestions.map(({ label, tag }, index) => {
            const Icon = tag ? Tag : ShoppingBag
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
