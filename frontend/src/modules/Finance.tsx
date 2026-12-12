import { useState } from 'react'
import { TagEditor, tripTags, useTagView } from '../Tags'
import ListSearch, { matchesSearch } from './ListSearch'
import { LedgerFilter, LedgerLink, LedgerRow, LedgerSummary } from './Ledger'
import TaggedList from './TaggedList'
import {
  Plus,
  X,
  ChevronDown,
  CircleDollarSign,
  Pencil,
  ReceiptText,
  type LucideIcon,
  ShoppingBag,
  BedDouble,
  CarFront,
  Utensils,
} from 'lucide-react'
import {
  Field,
  Modal,
  Select,
  Tabs,
  categories,
  dayNow,
  moneyLabel,
  qty,
  todayLabel,
} from './ui'
import { useTrip, type Expense } from './context'
import { MoneyFields, paymentBody, paymentValue } from './money'

const categoryIcons: Record<string, LucideIcon> = {
  mobility: CarFront,
  food: Utensils,
  purchase: ShoppingBag,
  lodging: BedDouble,
}

function ExpenseForm({ item, onClose }: { item?: Expense; onClose: () => void }) {
  const { data, save } = useTrip()
  const base = data.trip.currency
  const [title, setTitle] = useState(item?.title ?? '')
  const [date, setDate] = useState(item?.date || dayNow())
  const [category, setCategory] = useState(item?.category || 'other')
  const [status, setStatus] = useState<string>(item?.status || 'paid')
  const [tags, setTags] = useState(item?.tags ?? [])
  const [notes, setNotes] = useState(item?.notes || '')
  const [amount, setAmount] = useState(paymentValue(base, item?.amount, item?.currency, item?.exchange_rate))
  async function submit() {
    await save(
      item ? `expenses/${item.id}` : 'expenses',
      item ? 'PATCH' : 'POST',
      { title: title.trim(), date, category, status, notes, tags, ...paymentBody(amount, base) },
      item ? 'Buchung aktualisiert.' : 'Ausgabe erfasst.',
    )
    onClose()
  }
  return (
    <Modal
      title={item ? 'Buchung bearbeiten' : 'Ausgabe erfassen'}
      onClose={onClose}
      onSubmit={submit}
    >
      <div className="rr-m-grid">
        <Field full label="Bezeichnung">
          <input
            autoFocus
            required
            pattern=".*\S.*"
            maxLength={180}
            placeholder="z. B. Eintritt Nationalpark"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <MoneyFields value={amount} base={base} onChange={setAmount} />
        <Field label="Kategorie">
          <Select value={category} onChange={setCategory}>
            {!categories[category] && <option value={category}>{category}</option>}
            {Object.entries(categories).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Datum">
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {item?.source_type === 'shopping' ? (
          <p className="rr-field-note wide">Der Einkauf ist bereits bezahlt. Änderungen am Betrag lassen den Vorrat unverändert.</p>
        ) : (
          <fieldset className="rr-payment-status wide">
            <legend>Zahlungsstatus</legend>
            <div>
              <label>
                <input type="radio" name="payment" checked={status === 'paid'} onChange={() => setStatus('paid')} />
                Bezahlt
              </label>
              <label>
                <input type="radio" name="payment" checked={status === 'planned'} onChange={() => setStatus('planned')} />
                Geplant
              </label>
            </div>
          </fieldset>
        )}
        <Field full label="Notizen">
          <textarea rows={2} maxLength={16000} placeholder="Optional · Markdown möglich" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <details className="rr-extra-fields wide" open={Boolean(item?.tags?.length)}>
          <summary>{tags.length ? `Tags (${tags.length})` : 'Tags hinzufügen'}</summary>
          <TagEditor value={tags} onChange={setTags} suggestions={tripTags(data)} />
        </details>
        {(item?.source_type === 'purchases' || item?.source_type === 'mobility') && (
          <p className="rr-field-note wide">Betrag und Zahlungsstatus werden auch {item.source_type === 'purchases' ? 'in der Anschaffung' : 'unter Auto & Verkehr'} aktualisiert.</p>
        )}
      </div>
      {!!item?.items?.length && (
        <div className="rr-m-receipt">
          <h3>Artikel auf diesem Bon</h3>
          {item.items.map((line, idx) => (
            <p key={idx}>
              <span>{line.name}</span>
              <span>
                {qty(line.quantity)} {line.unit}
              </span>
            </p>
          ))}
        </div>
      )}
    </Modal>
  )
}

function PaymentForm({ item, onClose }: { item: Expense; onClose: () => void }) {
  const { data, save } = useTrip()
  const base = data.trip.currency
  const [date, setDate] = useState(dayNow())
  const [value, setValue] = useState(() => paymentValue(base, item.amount, item.currency, item.exchange_rate))
  async function submit() {
    await save(`expenses/${item.id}`, 'PATCH', {
      ...paymentBody(value, base), date, status: 'paid',
    }, 'Zahlung bestätigt.')
    onClose()
  }
  return (
    <Modal title="Zahlung bestätigen" save="Als bezahlt speichern" onSubmit={submit} onClose={onClose}>
      <div className="rr-m-grid">
        <p className="ledger-payment-name">{item.title}</p>
        <MoneyFields value={value} base={base} onChange={setValue} label="Tatsächlicher Betrag" />
        <Field label="Bezahlt am" full>
          <input type="date" required value={date} onChange={event => setDate(event.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

function BudgetSummary({ onEditTrip, category, onCategory }: {
  onEditTrip: () => void
  category: string
  onCategory: (key: string) => void
}) {
  const { data } = useTrip()
  const [showCategories, setShowCategories] = useState(false)
  const { budget, currency } = data.trip
  const total = Math.round(budget * 100)
  const sums = { planned: 0, paid: 0 }
  const breakdown = new Map<string, number>()
  for (const e of data.expenses) {
    const cents = Math.round(e.base_amount * 100)
    sums[e.status] += cents
    breakdown.set(e.category, (breakdown.get(e.category) ?? 0) + cents)
  }
  const used = sums.paid + sums.planned
  const available = total - used
  const amount = (cents: number) => moneyLabel(cents / 100, currency)
  const scale = Math.max(total, used, 1)
  return (
    <LedgerSummary label={available < 0 ? 'Über Budget' : 'Verfügbar'} value={amount(Math.abs(available))}>
      <section className="ledger-box">
        <div className="ledger-heading">
          <h2>Reisebudget</h2>
          <button type="button" className="ledger-link" aria-label="Budget ändern" onClick={onEditTrip}>
            <Pencil size={14} /> Ändern
          </button>
        </div>
        <strong className="ledger-total">{amount(total)}</strong>
        <div className="rr-m-track" aria-hidden>
          <span style={{ width: sums.paid / scale * 100 + '%' }} />
          <i style={{ width: sums.planned / scale * 100 + '%' }} />
        </div>
        <dl className="ledger-stats">
          <div><dt><i className="ledger-dot paid" />Bereits bezahlt</dt><dd>{amount(sums.paid)}</dd></div>
          <div><dt><i className="ledger-dot" />Noch geplant</dt><dd>{amount(sums.planned)}</dd></div>
          <div className={available < 0 ? 'ledger-balance over' : 'ledger-balance'}>
            <dt>{available < 0 ? 'Über Budget' : 'Verfügbar'}</dt>
            <dd>{amount(Math.abs(available))}</dd>
          </div>
        </dl>
      </section>
      {breakdown.size > 0 && (
        <section className="ledger-box ledger-breakdown">
          <h2>Kosten je Kategorie</h2>
          <button type="button" className="ledger-breakdown-toggle" aria-expanded={showCategories}
            onClick={() => setShowCategories(!showCategories)}>
            Kosten je Kategorie <ChevronDown size={16} aria-hidden />
          </button>
          <p>Bezahlt und geplant</p>
          {[...breakdown].sort((a, b) => b[1] - a[1]).map(([key, cost]) => (
            <button type="button" key={key} aria-pressed={category === key}
              onClick={() => { onCategory(category === key ? '' : key); setShowCategories(false) }}>
              <span>{categories[key] ?? key}</span>
              <strong>{amount(cost)}</strong>
              <span aria-hidden className="ledger-share"><i style={{width: cost / Math.max(1, used) * 100 + '%'}} /></span>
            </button>
          ))}
        </section>
      )}
    </LedgerSummary>
  )
}

export default function Finance({
  startExpense, onHandled, onEditTrip,
}: {
  startExpense: boolean
  onHandled: () => void
  onEditTrip: () => void
}) {
  const { data, save } = useTrip()
  const [filter, setFilter] = useState<'all' | 'planned' | 'paid'>('all')
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<Expense | 'new' | null>(null)
  const [payment, setPayment] = useState<Expense | null>(null)
  const [remove, setRemove] = useState<Expense | null>(null)
  const base = data.trip.currency
  const options = { ...categories }
  for (const e of data.expenses) options[e.category] ??= e.category
  const entries = data.expenses
    .filter(e => (!category || e.category === category) && (filter === 'all' || filter === e.status))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  const visible = !query.trim() ? entries : entries.filter(e => matchesSearch(query, e.title, e.notes, options[e.category], e.date,
    todayLabel(e.date), e.currency, String(e.amount), moneyLabel(e.amount, e.currency),
    ...e.tags, ...(e.items ?? []).map(line => line.name)))
  const view = useTagView(visible, data.expenses)
  const filtered = Boolean(query.trim() || category || filter !== 'all' || view.active)
  const close = () => {
    setEditor(null)
    if (startExpense) onHandled()
  }
  return (
    <div className="rr-module ledger">
      <header className="rr-m-header">
        <h1>Finanzen</h1>
        <button className="rr-m-button primary" type="button" aria-label="Ausgabe erfassen" onClick={() => setEditor('new')}>
          <Plus size={18} /> <span>Ausgabe<span className="ledger-wide"> erfassen</span></span>
        </button>
      </header>
      <BudgetSummary onEditTrip={onEditTrip} category={category} onCategory={setCategory} />
      <section className="rr-m-card ledger-list" aria-label="Ausgabenbuch">
        <div className="ledger-toolbar">
          <ListSearch items={entries.filter(view.matchesTag)} query={query} onQueryChange={setQuery} label="Ausgaben durchsuchen"
            placeholder="Buchung, Artikel, Tag …" title={item => item.title} />
          <LedgerFilter label="Alle Kategorien" options={options} value={category} onChange={setCategory} />
        </div>
        <div className="ledger-filters">
          <Tabs value={filter} onChange={setFilter} tabs={[
            { value: 'all', label: 'Alle' },
            { value: 'planned', label: 'Geplant' },
            { value: 'paid', label: 'Bezahlt' },
          ]} />
          {filtered && (
            <button className="ledger-link" type="button"
              onClick={() => { setCategory(''); setQuery(''); setFilter('all'); view.resetTag() }}>
              <X size={14} /> Zurücksetzen
            </button>
          )}
        </div>
        <TaggedList view={view} query={query} emptyIcon={ReceiptText}
          emptyText={filtered ? 'Keine passenden Buchungen gefunden.' : 'Hier erscheinen deine Ausgaben und geplanten Kosten.'}>
          {e => (
            <LedgerRow key={e.id} item={e} kind="expense" icon={categoryIcons[e.category] ?? CircleDollarSign}
              subtitle={`${todayLabel(e.date)} · ${options[e.category]}`} amount={moneyLabel(e.base_amount, base)}
              status={e.status === 'paid' ? 'Bezahlt' : 'Geplant'} paid={e.status === 'paid'}
              action={e.status === 'planned' ? {
                label: 'bezahlen', caption: 'Bezahlen', onClick: () => setPayment(e),
              } : undefined}
              onEdit={() => setEditor(e)} onRemove={() => setRemove(e)}>
              <p>{e.status === 'paid' ? 'Bezahlt am ' : 'Geplant für den '}{todayLabel(e.date)}</p>
              {e.currency !== base && <p>
                {moneyLabel(e.amount, e.currency)} · 1 {e.currency} = {e.exchange_rate.toLocaleString('de-DE', { maximumFractionDigits: 10 })} {base}
              </p>}
              {e.source_type === 'mobility' && e.source_id &&
                <LedgerLink kind="mobility" id={e.source_id}>Im Fahrtenbuch öffnen</LedgerLink>}
              {e.source_type === 'purchases' && e.source_id &&
                <LedgerLink kind="purchase" id={e.source_id}>Anschaffung öffnen</LedgerLink>}
              {!!e.items?.length && <div className="rr-m-receipt">
                {e.items.map(line =>
                  <p key={line.id}><span>{line.name}</span><span>{qty(line.quantity)} {line.unit}</span></p>)}
              </div>}
            </LedgerRow>
          )}
        </TaggedList>
      </section>
      {(editor || startExpense) && <ExpenseForm item={editor && editor !== 'new' ? editor : undefined} onClose={close} />}
      {payment && <PaymentForm item={payment} onClose={() => setPayment(null)} />}
      {remove && (
        <Modal title="Buchung löschen?" save="Löschen" danger onClose={() => setRemove(null)}
          onSubmit={async () => {
            await save(`expenses/${remove.id}`, 'DELETE', undefined, 'Buchung gelöscht.')
            setRemove(null)
          }}>
          <p>„{remove.title}“ aus dem Ausgabenbuch entfernen?</p>
          {(remove.source_type === 'mobility' || remove.source_type === 'purchases') &&
            <p>Der verknüpfte Eintrag bleibt erhalten, sein Preis wird entfernt.</p>}
        </Modal>
      )}
    </div>
  )
}
