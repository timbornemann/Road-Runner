import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ListFilter, type LucideIcon } from 'lucide-react'
import { useTagView } from '../Tags'
import { Empty } from './ui'

export default function TaggedList<T extends { tags: string[] }>({
  items,
  emptyText,
  emptyIcon,
  children,
}: {
  items: T[]
  emptyText: string
  emptyIcon: LucideIcon
  children: (item: T) => ReactNode
}) {
  const view = useTagView(items)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersId = useId()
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
            {view.active ? 'Tagfilter aktiv' : view.grouped ? 'Tags gruppiert' : 'Tagfilter'}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div className="rr-m-filter-options" id={filtersId}>
            {view.controls}
          </div>
        </div>
      )}
      {view.filtered.length === 0 ? (
        <Empty icon={emptyIcon} text={view.active ? 'Keine passenden Einträge für diesen Tag.' : emptyText} />
      ) : (
        view.groups.map((group) => (
          <div key={group.key} className="rr-m-list-group">
            {view.grouped && <h3 className="rr-m-group-name">{group.label}</h3>}
            {group.items.map(children)}
          </div>
        ))
      )}
    </>
  )
}
