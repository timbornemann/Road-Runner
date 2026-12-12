import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, ClipboardList, Plus, SearchX, X } from 'lucide-react'
import { tagGroupKeys, useTagView } from '../Tags'
import { useTrip, type Purchase } from './context'
import { Empty, Modal, moneyLabel } from './ui'
import { CompletePurchase, PurchaseForm } from './PurchaseForm'
import QuickPurchase from './QuickPurchase'
import PurchaseRow from './PurchaseRow'
import ListSearch, { matchesSearch } from './ListSearch'
import './purchases.css'

type Filter = 'all' | 'open' | 'done'
type Editor = { action: 'edit' | 'complete' | 'remove'; item: Purchase }

function PurchaseTotals() {
  const { data } = useTrip()
  const done = data.purchases.filter(item => item.done).length
  const total = data.purchases.length
  const costs = { paid: 0, planned: 0 }
  for (const expense of data.expenses) {
    if (expense.source_type === 'purchases') costs[expense.status] += expense.base_amount
  }
  return (
    <div className="purchase-totals">
      <div>
        <h1>Anschaffungen</h1>
        {total > 0 && (
          <div className="purchase-progress">
            <progress value={done} max={total} aria-label="Erledigte Anschaffungen" />
            <span>{done} von {total} erledigt</span>
          </div>
        )}
      </div>
      <dl>
        <div><dt>Noch geplant</dt><dd>{moneyLabel(costs.planned, data.trip.currency)}</dd></div>
        <div><dt>Bezahlt</dt><dd>{moneyLabel(costs.paid, data.trip.currency)}</dd></div>
      </dl>
    </div>
  )
}

export default function Purchases() {
  const { data, save } = useTrip()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const [folded, setFolded] = useState(new Set<string>())
  const [searchFolded, setSearchFolded] = useState(new Set<string>())
  const searching = Boolean(query.trim())
  const collapsed = searching ? searchFolded : folded
  const setCollapsed = searching ? setSearchFolded : setFolded
  const items = data.purchases
    .filter(item => filter === 'all' || item.done === (filter === 'done'))
    .sort((a, b) => Number(a.done) - Number(b.done) || b.id - a.id)
  // Keep the tag selection valid even if the current search or status has no matches.
  const view = useTagView(items.filter(item => matchesSearch(
    query, item.title, ...item.tags, item.notes, ...(item.links ?? []).flatMap(link => [link.label, link.url]),
  )), data.purchases)
  const filtered = view.active || filter !== 'all' || searching
  const allCollapsed = view.groups.every(group => collapsed.has(group.key))
  const expenses = new Map(data.expenses.map(expense => [expense.id, expense]))
  const close = () => setEditor(null)

  function updateQuery(value: string) {
    setQuery(value)
    setSearchFolded(new Set())
  }

  function toggleGroup(key: string) {
    const next = new Set(collapsed)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setCollapsed(next)
  }

  function toggleAllGroups() {
    const next = new Set(collapsed)
    for (const { key } of view.groups) {
      if (allCollapsed) next.delete(key)
      else next.add(key)
    }
    setCollapsed(next)
  }

  function reset() {
    updateQuery('')
    setFilter('all')
    view.resetTag()
  }

  useLayoutEffect(() => {
    if (adding) titleInput.current?.focus()
  }, [adding])

  function added(tags: string[], done: boolean) {
    setAdding(false)
    if (!view.matchesTag({ tags })) view.resetTag()
    if (filter !== 'all' && done !== (filter === 'done')) setFilter('all')
    updateQuery('')
    setFolded(previous => {
      const next = new Set(previous)
      for (const key of tagGroupKeys(tags)) next.delete(key)
      return next
    })
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return
      const target = titleInput.current?.offsetWidth ? titleInput.current : addButton.current
      target?.focus({ preventScroll: true })
    })
  }

  return (
    <div className="rr-module purchases">
      <header className="rr-m-header purchase-header">
        <PurchaseTotals />
        <button ref={addButton} type="button" className="rr-m-button primary purchase-new" onClick={() => setAdding(!adding)}
          aria-expanded={adding} aria-controls="purchase-add"
          aria-label={adding ? 'Schnellerfassung schließen' : 'Neue Anschaffung'}>
          {adding ? <X size={18} /> : <><Plus size={18} /> Neu</>}
        </button>
      </header>
      <div className={'purchase-layout' + (adding ? ' adding' : '')}>
        <QuickPurchase titleInput={titleInput} selectedTag={view.selectedTag} onAdded={added} />
        <section className="purchase-list" aria-label="Anschaffungsliste">
          <div className="purchase-toolbar">
            <ListSearch items={items.filter(view.matchesTag)} query={query} onQueryChange={updateQuery}
              title={item => item.title} label="Anschaffungen durchsuchen" placeholder="Artikel, Tags, Links oder Notizen" />
            {(view.hasTags || view.active || view.grouped) && view.controls}
          </div>
          <div className="purchase-filter-bar">
            <div className="purchase-tabs" role="group" aria-label="Status">
              {([['all', 'Alle'], ['open', 'Offen'], ['done', 'Erledigt']] as const).map(([key, label]) => (
                <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="purchase-results">
              <span role="status">{view.filtered.length} Artikel</span>
              {filtered && (
                <button type="button" onClick={reset} className="purchase-reset" aria-label="Filter zurücksetzen">
                  <X size={14} /> Zurücksetzen
                </button>
              )}
              {view.grouped && view.groups.length > 0 && (
                <button type="button" onClick={toggleAllGroups}>
                  {allCollapsed ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />}
                  {allCollapsed ? 'Alle aufklappen' : 'Alle einklappen'}
                </button>
              )}
            </div>
          </div>
          {view.filtered.length === 0 && (
            <Empty icon={filtered ? SearchX : ClipboardList}
              text={filtered ? 'Keine passenden Anschaffungen gefunden.' : 'Noch keine Anschaffungen geplant.'} />
          )}
          {view.groups.map(group => {
            const expanded = !view.grouped || !collapsed.has(group.key)
            return (
              <div key={group.key} className="purchase-group">
                {view.grouped && (
                  <h3>
                    <button className="purchase-group-trigger" type="button" aria-expanded={expanded}
                      onClick={() => toggleGroup(group.key)}>
                      <ChevronRight size={17} /> {group.label}
                      <span>{group.items.length}</span>
                    </button>
                  </h3>
                )}
                {expanded && group.items.map(item => (
                  <PurchaseRow
                    key={item.id}
                    item={item}
                    groupTag={view.grouped ? group.label : undefined}
                    currency={data.trip.currency}
                    expense={item.expense_id ? expenses.get(item.expense_id) : undefined}
                    onComplete={() => setEditor({ action: 'complete', item })}
                    onEdit={() => setEditor({ action: 'edit', item })}
                    onRemove={() => setEditor({ action: 'remove', item })}
                  />
                ))}
              </div>
            )
          })}
        </section>
      </div>
      {editor?.action === 'edit' && <PurchaseForm item={editor.item} onClose={close} />}
      {editor?.action === 'complete' && <CompletePurchase item={editor.item} onClose={close} />}
      {editor?.action === 'remove' && (
        <Modal title="Anschaffung löschen?" save="Löschen" danger onClose={close}
          onSubmit={async () => {
            await save(`purchases/${editor.item.id}`, 'DELETE', undefined, 'Anschaffung gelöscht.')
            close()
          }}>
          <p>„{editor.item.title}“{editor.item.expense_id ? ' mit der zugehörigen Buchung' : ''} entfernen?</p>
        </Modal>
      )}
    </div>
  )
}
