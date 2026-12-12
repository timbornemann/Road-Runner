import { NotebookBacklinks, useNotebookNavigation } from '../NotebookNavigation'
import { useQuickActions, type QuickAction } from '../QuickActions'
import { useEffect, useId, useRef, useState } from 'react'
import { TagChips, TagEditor, tagKey, tripTags, useTagView } from '../Tags'
import TaggedList from './TaggedList'
import {
  ChevronDown,
  ListPlus,
  Plus,
  CheckCheck,
  CircleMinus,
  Package,
  Pencil,
  ReceiptText,
  ShoppingBasket,
  ShoppingCart,
  Trash2,
} from 'lucide-react'
import {
  Card,
  Field,
  IconButton,
  Modal,
  Row,
  dayNow,
  moneyLabel,
  qty,
  todayLabel,
} from './ui'
import { checkoutKey, useTrip, type Shopping, type Stock, type Expense } from './context'
import { MoneyFields, paymentBody, paymentValue } from './money'
import ListSearch, { matchesSearch } from './ListSearch'
import Markdown from '../Markdown'
import './pantry.css'

type Shelf = 'pantry' | 'shopping'
type Tab = Shelf | 'receipts'
type Editor = { shelf: Shelf; item?: Stock | Shopping; prefill?: Stock }
function ItemForm({ shelf, item, prefill, onClose, onSaved, onDelete }: Editor & {
  onClose?: () => void
  onSaved: () => void
  onDelete?: () => void
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const { data, save } = useTrip()
  const [name, setName] = useState(item?.name || prefill?.name || '')
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1))
  const [unit, setUnit] = useState(item?.unit || prefill?.unit || 'Stk.')
  const [tags, setTags] = useState(item?.tags ?? prefill?.tags ?? [])
  const stock = shelf === 'pantry'
  const existing = data.pantry.find(p => tagKey(p.name) === tagKey(name) && tagKey(p.unit) === tagKey(unit))
  async function submit() {
    await save(
      item ? `${shelf}/${item.id}` : shelf,
      item ? 'PATCH' : 'POST',
      { name: name.trim(), quantity: Number(quantity), unit: unit.trim(), tags },
      stock ? 'Vorrat gespeichert.' : 'Einkaufsliste aktualisiert.',
    )
    onSaved()
  }
  const tagEditor = <TagEditor key={revision} value={tags} onChange={setTags} suggestions={tripTags(data)} />
  const amounts = (
    <>
      <Field label="Menge">
        <input
          type="number"
          min={stock ? '0' : '0.001'}
          step="0.001"
          required
          inputMode="decimal"
          value={quantity}
          onFocus={onClose ? event => event.target.select() : undefined}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </Field>
      <Field label="Einheit">
        <input list={id + '-unit'} maxLength={40} value={unit}
          onFocus={onClose ? event => event.target.select() : undefined}
          onChange={(e) => setUnit(e.target.value)} />
        <datalist id={id + '-unit'}>
          {['Stk.', 'kg', 'g', 'l', 'ml', 'Packung', 'Dose', 'Flasche'].map((u) => (
            <option value={u} key={u} />
          ))}
        </datalist>
      </Field>
    </>
  )
  const fields = (
    <div className="rr-m-grid">
      <Field full label="Artikel">
        <input
          ref={input}
          autoFocus={!!onClose}
          autoComplete="off"
          pattern=".*\S.*"
          required
          value={name}
          maxLength={180}
          list={id + '-stock'}
          placeholder="z. B. Haferflocken"
          onChange={(e) => {
            setName(e.target.value)
            const match = data.pantry.find((p) => p.name === e.target.value)
            if (match) setUnit(match.unit)
          }}
        />
        <datalist id={id + '-stock'}>
          {Array.from(new Set(data.pantry.map((p) => p.name))).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </Field>
      {onClose ? <div className="rr-field-pair wide">{amounts}</div> : amounts}
      {existing && !item && (
        <small className="pantry-hint wide">
          Bereits im Vorrat · {qty(existing.quantity)} {existing.unit}{stock ? ' · Die Menge wird addiert.' : ''}
        </small>
      )}
      <details className={onClose ? 'rr-extra-fields wide' : 'rr-m-tag-field pantry-tags'}
        open={Boolean(item?.tags?.length || prefill?.tags?.length)}>
        <summary>Tags {tags.length ? '(' + tags.length + ')' : 'hinzufügen'}</summary>
        {tagEditor}
      </details>
      {onDelete && item && (
        <button type="button" className="pantry-delete wide" onClick={onDelete} aria-label={item.name + ' löschen'}>
          <Trash2 size={16} /> Artikel löschen
        </button>
      )}
    </div>
  )
  if (onClose) return (
    <Modal title={item ? 'Artikel bearbeiten' : stock ? 'Vorrat eintragen' : 'Auf die Einkaufsliste setzen'}
      onClose={onClose} onSubmit={submit}>
      {fields}
    </Modal>
  )
  return (
    <aside className="pantry-add">
      <h2><ListPlus size={21} /> Schnell hinzufügen</h2>
      <form onSubmit={async event => {
        event.preventDefault()
        if (lock.current) return
        lock.current = true
        setBusy(true)
        setError('')
        try {
          await submit()
          setName('')
          setQuantity('1')
          setUnit('Stk.')
          setTags([])
          setRevision(previous => previous + 1)
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) input.current?.focus({ preventScroll: true })
          })
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Speichern fehlgeschlagen.')
        } finally {
          lock.current = false
          setBusy(false)
        }
      }}>
        <fieldset disabled={busy}>
          {fields}
          {error && <p className="rr-m-error" role="alert">{error}</p>}
          <button type="submit" className="rr-m-button primary">
            <Plus size={17} /> {stock ? 'Vorrat eintragen' : 'Auf die Einkaufsliste'}
          </button>
        </fieldset>
      </form>
    </aside>
  )
}
function Consume({ item, onClose }: { item: Stock; onClose: () => void }) {
  const { save } = useTrip()
  const [value, setValue] = useState(String(Math.min(1, item.quantity)))
  const remaining = item.quantity - Number(value)
  return (
    <Modal
      title="Verbrauch abbuchen"
      save="Verbrauch abbuchen"
      onClose={onClose}
      onSubmit={async () => {
        await save(`pantry/${item.id}/consume`, 'POST', { quantity: Number(value) }, 'Verbrauch abgebucht.')
        onClose()
      }}
    >
      <Field
        label={`${item.name} · Verbrauch in ${item.unit || 'Einheiten'}`}
        hint={`Im Vorrat · ${qty(item.quantity)} ${item.unit}`}
      >
        <input
          autoFocus
          type="number"
          inputMode="decimal"
          step="0.001"
          min="0.001"
          max={item.quantity}
          required
          value={value}
          onFocus={event => event.target.select()}
          onChange={(e) => setValue(e.target.value)}
        />
      </Field>
      <button type="button" className="pantry-use-all" onClick={() => setValue(String(item.quantity))}>
        Gesamten Vorrat übernehmen
      </button>
      {Number(value) > 0 && (
        <p className="rr-field-note" role="status">
          {remaining < 0 ? 'Der Verbrauch übersteigt den Vorrat.' : `Danach im Vorrat · ${qty(remaining)} ${item.unit}`}
        </p>
      )}
    </Modal>
  )
}
function Checkout({
  items,
  onClose,
  onComplete,
}: {
  items: Shopping[]
  onClose: () => void
  onComplete: () => void
}) {
  const { data, save } = useTrip()
  const [key] = useState(checkoutKey)
  const [amounts, setAmounts] = useState<Record<number, string>>(() =>
    Object.fromEntries(items.map((i) => [i.id, String(i.quantity)])),
  )
  const [title, setTitle] = useState('Lebensmitteleinkauf')
  const [date, setDate] = useState(dayNow)
  const [price, setPrice] = useState(paymentValue(data.trip.currency))
  async function submit() {
    await save(
      'shopping/checkout',
      'POST',
      {
        items: items.map((item) => ({ id: item.id, quantity: Number(amounts[item.id]) })),
        request_id: key,
        title: title.trim(),
        date,
        ...paymentBody(price, data.trip.currency),
      },
      'Einkauf in Vorrat und Ausgabenbuch übernommen.',
    )
    onComplete()
  }
  return (
    <Modal title="Einkauf abschließen" save="Einkauf buchen" onClose={onClose} onSubmit={submit}>
      <div className="rr-m-grid">
        <MoneyFields label="Bon-Gesamtbetrag" value={price} base={data.trip.currency} onChange={setPrice} />
      </div>
      <div className="rr-m-checkout-items pantry-checkout-items">
        <h3>Gekaufte Mengen ({items.length})</h3>
        <small>Bei Teilmengen bleibt der Rest auf der Einkaufsliste.</small>
        {items.map((item) => (
          <Field key={item.id} label={`${item.name} (${item.unit || 'Menge'})`}
            hint={Number(amounts[item.id]) > 0 && Number(amounts[item.id]) < item.quantity
              ? `Bleibt offen · ${qty(item.quantity - Number(amounts[item.id]))} ${item.unit}`
              : undefined}>
            <input
              type="number"
              aria-label={`Gekaufte Menge ${item.name}`}
              inputMode="decimal"
              step="0.001"
              required
              min="0.001"
              max={item.quantity}
              value={amounts[item.id]}
              onFocus={event => event.target.select()}
              onChange={(e) => setAmounts({ ...amounts, [item.id]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <div className="rr-m-grid">
        <Field label="Belegbezeichnung">
          <input required pattern=".*\S.*" maxLength={250} value={title}
            onFocus={event => event.target.select()} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Einkaufsdatum">
          <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

function Receipt({ entry }: { entry: Expense }) {
  const { data } = useTrip()
  const { open } = useNotebookNavigation()
  const quick = useQuickActions()
  const [expanded, setExpanded] = useState(false)
  const actions: QuickAction[] = [
    { label: 'Buchung öffnen', icon: ReceiptText, onClick: () => open({ kind: 'expense', id: entry.id }) },
    { label: expanded ? 'Beleg zuklappen' : 'Beleg aufklappen', icon: ChevronDown, onClick: () => setExpanded(!expanded) },
  ]
  return (
    <div className="pantry-receipt-row" onContextMenu={event => quick.open(event, actions, entry.title)}>
      <details className="pantry-receipt" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary>
          <ReceiptText size={19} />
          <span><strong>{entry.title}</strong><small>{todayLabel(entry.date)} · {entry.items.length} Artikel</small></span>
          <span>
            <strong>{moneyLabel(entry.base_amount, data.trip.currency)}</strong>
            {entry.currency !== data.trip.currency && <small>{moneyLabel(entry.amount, entry.currency)}</small>}
          </span>
          <ChevronDown size={16} />
        </summary>
        <div>
          {entry.items.map(item => (
            <p key={item.id}>{item.name}<span>{qty(item.quantity)} {item.unit}</span></p>
          ))}
          <TagChips tags={entry.tags} />
          {entry.notes && <Markdown text={entry.notes} className="rr-m-record-notes" />}
        </div>
      </details>
      {quick.button(actions, entry.title)}
      {quick.menu}
    </div>
  )
}

export default function Pantry({ startShopping, onHandled }: { startShopping?: boolean; onHandled?: () => void }) {
  const { data, save } = useTrip()
  const { target, index } = useNotebookNavigation()
  const quick = useQuickActions()
  const [tab, setTab] = useState<Tab>(startShopping || target?.kind === 'shopping' ? 'shopping' : 'pantry')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  function reset() {
    setQuery('')
    setFilter('all')
    currentView.resetTag()
  }
  function show(next: Tab) {
    setTab(next)
    reset()
  }
  useEffect(() => {
    if (startShopping) {
      show('shopping')
      onHandled?.()
    }
  }, [startShopping])

  const [editor, setEditor] = useState<Editor | null>(null)
  const [remove, setRemove] = useState<Editor | null>(null)
  const [consume, setConsume] = useState<Stock | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [checkout, setCheckout] = useState<Shopping[] | null>(null)
  const stock = data.pantry.slice().sort((a, b) => a.name.localeCompare(b.name, 'de'))
  const open = data.shopping.filter((i) => !i.done && i.quantity > 0)
  const selection = open.filter((i) => selected.includes(i.id))
  const purchased = data.shopping.filter(item => item.done && (
    (target?.kind === 'shopping' && target.id === item.id) || index.get('shopping/' + item.id)?.backlinks.length
  ))
  const receipts = data.expenses
    .filter((e) => e.source_type === 'shopping')
    .slice()
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.id - a.id)
  const toggle = (id: number) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((n) => n !== id) : [...prev, id]))
  const byName = (item: Stock) => matchesSearch(query, item.name, item.unit, ...item.tags)
  const stockSubset = filter === 'empty' ? stock.filter(item => !item.quantity) : stock
  const listSubset = filter === 'all' ? open : open.filter(item => selected.includes(item.id) === (filter === 'basket'))
  const filteredReceipts = receipts.filter(item =>
    matchesSearch(query, item.title, item.notes, todayLabel(item.date), ...item.tags, ...item.items.map(i => i.name)))
  const stockView = useTagView(stockSubset.filter(byName), stock)
  const shoppingView = useTagView(listSubset.filter(byName), open)
  const receiptView = useTagView(filteredReceipts, receipts)
  const currentView = tab === 'pantry' ? stockView : tab === 'shopping' ? shoppingView : receiptView
  const noMatch = query.trim() ? 'Keine passenden Einträge gefunden.' : ''
  const tabs = [
    ['pantry', 'Vorrat', stock.length],
    ['shopping', 'Einkaufsliste', open.length],
    ['receipts', 'Belege', receipts.length],
  ] as const
  const filters = tab === 'pantry'
    ? [['all', 'Alle'], ['empty', 'Aufgebraucht']]
    : [['all', 'Alle'], ['open', 'Offen'], ['basket', 'Im Korb']]

  function actionsFor(item: Stock | Shopping): QuickAction[] {
    const shelf = 'done' in item ? 'shopping' : 'pantry'
    const actions: QuickAction[] = [
      { label: 'Bearbeiten', icon: Pencil, onClick: () => setEditor({ shelf, item }) },
      { label: 'Löschen', icon: Trash2, danger: true, onClick: () => setRemove({ shelf, item }) },
    ]
    if ('done' in item) {
      const inBasket = selected.includes(item.id)
      if (inBasket) actions.unshift({
        label: 'Einkauf abschließen (' + selection.length + ')', icon: CheckCheck, onClick: () => setCheckout(selection),
      })
      actions.unshift({
        label: inBasket ? 'Aus dem Korb nehmen' : 'In den Korb legen', icon: ShoppingBasket, onClick: () => toggle(item.id),
      })
    } else {
      actions.unshift({
        label: 'Nachkaufen', icon: ShoppingCart, onClick: () => setEditor({ shelf: 'shopping', prefill: item }),
      })
      if (item.quantity > 0) actions.unshift({ label: 'Verbrauchen', icon: CircleMinus, onClick: () => setConsume(item) })
    }
    return actions
  }

  return (
    <div className="rr-module pantry">
      <header className="rr-m-header pantry-header">
        <h1>Vorräte &amp; Einkauf</h1>
        {tab !== 'receipts' && (
          <button type="button" className="rr-m-button primary pantry-new"
            aria-label={tab === 'pantry' ? 'Vorrat eintragen' : 'Artikel hinzufügen'}
            onClick={() => setEditor({ shelf: tab })}>
            <Plus size={18} /><span>Neu</span>
          </button>
        )}
      </header>
      <div className={'pantry-layout' + (tab === 'receipts' ? ' receipts' : '')}>
        <section className="pantry-main">
          <div className="pantry-tabs" role="group" aria-label="Ansicht">
            {tabs.map(([value, name, count]) => (
              <button key={value} type="button" aria-pressed={tab === value} onClick={() => show(value)}>
                {name}<span>{count}</span>
              </button>
            ))}
          </div>
          <div className="pantry-toolbar">
            {tab === 'receipts' ? (
              <>
                <ListSearch items={receipts.filter(receiptView.matchesTag).flatMap(r => [
                  { title: r.title, tags: r.tags },
                  ...r.items.map(i => ({ title: i.name, tags: [] })),
                ])} query={query} onQueryChange={setQuery}
                  label="Belege durchsuchen" placeholder="Beleg, Artikel oder Tag" title={r => r.title} />
                <span>Gesamt <strong>{moneyLabel(receiptView.filtered.reduce((sum, e) => sum + e.base_amount, 0), data.trip.currency)}</strong></span>
              </>
            ) : (
              <>
                <ListSearch items={(tab === 'pantry' ? stockSubset : listSubset).filter(currentView.matchesTag)}
                  query={query} onQueryChange={setQuery}
                  label={tab === 'pantry' ? 'Vorrat durchsuchen' : 'Einkaufsliste durchsuchen'}
                  placeholder="Artikel oder Tag" title={item => item.name} />
                <div className="pantry-filters" role="group" aria-label="Status">
                  {filters.map(([value, label]) => (
                    <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          {tab === 'pantry' ? (
            <TaggedList key="pantry" view={stockView} emptyIcon={Package} query={query}
              emptyText={noMatch || (filter === 'empty' ? 'Keine Artikel aufgebraucht.' : 'Trage hier deine ersten Lebensmittel ein.')}>
              {item => (
                <div key={item.id} className="rr-m-row pantry-item"
                  onContextMenu={event => quick.open(event, actionsFor(item), item.name)}>
                  <div className="pantry-info">
                    <strong>{item.name}</strong>
                    <TagChips tags={item.tags} />
                    <NotebookBacklinks target={{ kind: 'pantry', id: item.id }} />
                  </div>
                  <span className={'pantry-amount' + (!item.quantity ? ' empty' : '')}>
                    {item.quantity ? qty(item.quantity) + ' ' + item.unit : 'Leer'}
                  </span>
                  <div className="pantry-actions">
                    {item.quantity > 0 ? (
                      <IconButton icon={CircleMinus} label={item.name + ' verbrauchen'} caption="Verbrauchen"
                        onClick={() => setConsume(item)} />
                    ) : <span aria-hidden="true" />}
                    <IconButton icon={ShoppingCart} label={item.name + ' nachkaufen'} caption="Nachkaufen"
                      onClick={() => setEditor({ shelf: 'shopping', prefill: item })} />
                    <IconButton icon={Pencil} label={item.name + ' bearbeiten'}
                      onClick={() => setEditor({ shelf: 'pantry', item })} />
                    {quick.button(actionsFor(item), item.name)}
                  </div>
                </div>
              )}
            </TaggedList>
          ) : tab === 'shopping' ? (
            <TaggedList key="shopping" view={shoppingView} query={query} emptyIcon={ShoppingBasket}
              emptyText={noMatch || (!open.length ? 'Deine Einkaufsliste ist leer.' :
                filter === 'basket' ? 'Noch keine Artikel im Korb.' : 'Alle Artikel liegen im Korb.')}>
              {item => (
                <div className="rr-m-shopping-row pantry-item" key={item.id}
                  onContextMenu={event => quick.open(event, actionsFor(item), item.name)}>
                  <label className="rr-m-shopping-check">
                    <input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} />
                    <span className="pantry-info">
                      <strong>{item.name}</strong>
                      <TagChips tags={item.tags} />
                    </span>
                    <span className="pantry-amount">{qty(item.quantity)} {item.unit}</span>
                  </label>
                  <IconButton icon={Pencil} label={item.name + ' bearbeiten'}
                    onClick={() => setEditor({ shelf: 'shopping', item })} />
                  {quick.button(actionsFor(item), item.name)}
                  <NotebookBacklinks target={{ kind: 'shopping', id: item.id }} />
                </div>
              )}
            </TaggedList>
          ) : (
            <TaggedList key="receipts" view={receiptView} query={query} emptyIcon={ReceiptText}
              emptyText={noMatch || 'Dein erster abgeschlossener Einkauf erscheint hier.'}>
              {item => <Receipt entry={item} key={item.id} />}
            </TaggedList>
          )}
          {tab === 'shopping' && selection.length > 0 && (
            <div className="pantry-checkout">
              <span role="status">{selection.length} von {open.length} im Korb</span>
              <button type="button" className="rr-m-button primary" onClick={() => setCheckout(selection)}>
                <CheckCheck size={18} /> Einkauf abschließen ({selection.length})
              </button>
            </div>
          )}
        </section>
        {tab !== 'receipts' && <ItemForm key={tab} shelf={tab} onSaved={reset} />}
        {tab === 'shopping' && purchased.length > 0 && (
          <Card title="Eingekaufte Artikel im Planungsheft">
            {purchased.map(item => <Row key={item.id} title={item.name} detail="Eingekauft"
              target={{ kind: 'shopping', id: item.id }} />)}
          </Card>
        )}
      </div>
      {quick.menu}
      {editor && (
        <ItemForm {...editor} onClose={() => setEditor(null)}
          onSaved={() => {
            if (editor.shelf === tab && !editor.item) reset()
            setEditor(null)
          }}
          onDelete={() => {
            setRemove(editor)
            setEditor(null)
          }} />
      )}
      {consume && <Consume item={consume} onClose={() => setConsume(null)} />}
      {checkout && (
        <Checkout
          items={checkout}
          onClose={() => setCheckout(null)}
          onComplete={() => {
            setCheckout(null)
            setSelected([])
            reset()
          }}
        />
      )}
      {remove?.item && (
        <Modal
          title="Artikel löschen?"
          save="Löschen"
          danger
          onClose={() => setRemove(null)}
          onSubmit={async () => {
            await save(`${remove.shelf}/${remove.item!.id}`, 'DELETE', undefined, 'Artikel gelöscht.')
            setRemove(null)
          }}
        >
          <p>
            „{remove.item.name}“ aus {remove.shelf === 'pantry' ? 'deinem Vorrat' : 'deiner Einkaufsliste'}
            entfernen?
          </p>
        </Modal>
      )}
    </div>
  )
}
