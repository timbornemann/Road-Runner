import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ListFilter, type LucideIcon } from 'lucide-react'
import type { useTagView } from '../Tags'
import { Empty } from './ui'

export default function TaggedList<T extends { tags: string[] }>({
  view,
  query = '',
  emptyText,
  emptyIcon,
  children,
}: {
  view: ReturnType<typeof useTagView<T>>
  query?: string
  emptyText: string
  emptyIcon: LucideIcon
  children: (item: T) => ReactNode
}) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersId = useId()
  const [folded, setFolded] = useState(new Set<string>())
  const [searchFolds, setSearchFolds] = useState({ query: '', keys: new Set<string>() })
  const searching = Boolean(query.trim())
  const collapsed = searching ? (searchFolds.query === query ? searchFolds.keys : new Set<string>()) : folded
  const allFolded = view.groups.every(group => collapsed.has(group.key))
  function fold(keys: string[], hide: boolean) {
    const next = new Set(collapsed)
    for (const key of keys) {
      if (hide) next.add(key)
      else next.delete(key)
    }
    if (searching) setSearchFolds({ query, keys: next })
    else setFolded(next)
  }
  return (
    <>
      {(view.hasTags || view.active || view.grouped) && (
        <div className="rr-m-list-controls">
          <button
            type="button"
            className="rr-m-filter-toggle"
            aria-expanded={filtersOpen}
            aria-controls={filtersId}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <ListFilter size={16} aria-hidden="true" />
            {view.active ? view.selectedTag ?? 'Ohne Tag' : view.grouped ? 'Tags gruppiert' : 'Tagfilter'}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div className="rr-m-filter-options" id={filtersId}>
            {view.controls}
          </div>
        </div>
      )}
      {view.grouped && view.groups.length > 1 && (
        <div className="rr-m-fold-all">
          <span>{view.filtered.length} Einträge</span>
          <button type="button" onClick={() => fold(view.groups.map(group => group.key), !allFolded)}>
            {allFolded ? 'Alle aufklappen' : 'Alle einklappen'}
          </button>
        </div>
      )}
      {view.filtered.length === 0 ? (
        <Empty icon={emptyIcon} text={view.active ? 'Keine passenden Einträge für diesen Tag.' : emptyText} />
      ) : (
        view.groups.map((group) => (
          <div key={group.key} className="rr-m-list-group">
            {view.grouped && (
              <h3 className="rr-m-group-name">
                <button type="button" aria-expanded={!collapsed.has(group.key)}
                  onClick={() => fold([group.key], !collapsed.has(group.key))}>
                  <ChevronRight size={16} /> {group.label} <span>{group.items.length}</span>
                </button>
              </h3>
            )}
            {(!view.grouped || !collapsed.has(group.key)) && group.items.map(children)}
          </div>
        ))
      )}
    </>
  )
}
