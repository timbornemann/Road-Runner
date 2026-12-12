import { useId, useState } from 'react'
import { TagEditor, tripTags, useTagView } from '../Tags'
import { matchingPlaces } from '../search'
import ListSearch, { matchesSearch } from './ListSearch'
import { LedgerFilter, LedgerLink, LedgerRow, LedgerSummary } from './Ledger'
import TaggedList from './TaggedList'
import {
  CarFront,
  Plus,
  X,
  CircleParking,
  Fuel,
  Gauge,
  Ship,
  Ticket,
  TrainFront,
  type LucideIcon,
} from 'lucide-react'
import {
  Field,
  Modal,
  Select,
  Tabs,
  dayNow,
  kindNames,
  moneyLabel,
  qty,
  todayLabel,
} from './ui'
import { useTrip, type Ride } from './context'
import { MoneyFields, paymentBody, paymentValue } from './money'

const kinds: Record<string, string> = { ...kindNames, parking: 'Parken', toll: 'Maut' }
const icons: Record<string, LucideIcon> = {
  fuel: Fuel,
  ferry: Ship,
  train: TrainFront,
  parking: CircleParking,
  toll: Ticket,
  other: CarFront,
}
function timeLabel(date?: string | null) {
  if (!date) return ''
  const [d, t] = date.split('T')
  return `${todayLabel(d)}${t ? `, ${t.slice(0, 5)} Uhr` : ''}`
}
function RideForm({ item, initialKind = 'ferry', onClose }: { item?: Ride; initialKind?: string; onClose: () => void }) {
  const { data, save } = useTrip()
  const e = data.expenses.find((e) => e.id === item?.expense_id)
  const [kind, setKind] = useState<string>(item?.kind || initialKind)
  const [title, setTitle] = useState(item?.title || '')
  const [date, setDate] = useState(item?.date || dayNow())
  const [origin, setOrigin] = useState(item?.origin || '')
  const [destination, setDestination] = useState(item?.destination || '')
  const [dep, setDep] = useState(item?.departure?.slice(0, 16) || '')
  const [arr, setArr] = useState(item?.arrival?.slice(0, 16) || '')
  const [litres, setLitres] = useState(String(item?.quantity ?? ''))
  const [km, setKm] = useState(String(item?.odometer ?? ''))
  const [stop, setStop] = useState(String(item?.stop_id ?? ''))
  const [stopQuery, setStopQuery] = useState('')
  const placeNames = useId()
  const [tags, setTags] = useState(item?.tags ?? [])
  const [notes, setNotes] = useState(item?.notes || '')
  const immediate = ['fuel', 'toll', 'parking'].includes(initialKind)
  const [done, setDone] = useState(item ? !!item.done : immediate)
  const [paid, setPaid] = useState(item ? !!item.paid : immediate)
  const [amount, setAmount] = useState(
    paymentValue(
      data.trip.currency,
      e?.amount ?? (item?.estimated_cost || undefined),
      e?.currency ?? item?.currency,
      e?.exchange_rate ?? item?.exchange_rate,
    ),
  )
  const transit = kind === 'train' || kind === 'ferry'
  const unitPrice = kind === 'fuel' && Number(litres) > 0 && Number(amount.amount) > 0 && /^[A-Z]{3}$/.test(amount.currency)
    ? moneyLabel(Number(amount.amount) / Number(litres), amount.currency)
    : null
  const stops = stopQuery.trim() ? matchingPlaces(data.places, stopQuery) : data.places
  const selectedStop = data.places.find(place => String(place.id) === stop)
  const chooseKind = (k: string) => {
    setKind(k)
    if (!item) {
      setPaid(['fuel', 'toll', 'parking'].includes(k))
      setDone(['fuel', 'toll', 'parking'].includes(k))
    }
  }
  async function submit() {
    const p = paymentBody(amount, data.trip.currency)
    await save(
      item ? `mobility/${item.id}` : 'mobility',
      item ? 'PATCH' : 'POST',
      {
        title: title.trim() || kinds[kind],
        kind,
        date,
        stop_id: stop ? Number(stop) : null,
        quantity: kind === 'fuel' && litres ? Number(litres) : null,
        odometer: kind === 'fuel' && km ? Number(km) : null,
        origin: transit ? origin : '',
        destination: transit ? destination : '',
        departure: transit && dep ? dep : null,
        arrival: transit && arr ? arr : null,
        notes,
        tags,
        done,
        paid,
        estimated_cost: p.amount,
        currency: p.currency,
        exchange_rate: p.exchange_rate,
      },
      'Mobilitätseintrag gespeichert.',
    )
    onClose()
  }
  return (
    <Modal
      title={
        item ? 'Mobilitätseintrag bearbeiten' : kind === 'fuel' ? 'Tankstopp erfassen' : 'Mobilitätseintrag hinzufügen'
      }
      onClose={onClose}
      onSubmit={submit}
    >
      <div className="rr-m-grid">
        <div className="rr-field-pair rr-ride-day wide">
          <Field label="Art">
            <Select value={kind} onChange={chooseKind}>
              {Object.entries(kinds).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Reisetag / Datum">
            <input type="date" required value={date} onChange={event => {
              const next = event.target.value
              setDate(next)
              if (transit && dep && next) setDep(next + dep.slice(10))
            }} />
          </Field>
        </div>
        {kind === 'fuel' && (
          <div className="rr-field-pair wide">
            <Field label="Getankte Liter">
              <input
                type="number"
                required
                min="0.001"
                step="0.001"
                inputMode="decimal"
                placeholder="z. B. 35,5"
                value={litres}
                onChange={(e) => setLitres(e.target.value)}
              />
            </Field>
            <Field label="Kilometerstand (km)">
              <input
                type="number"
                required
                min="0"
                step="0.001"
                inputMode="decimal"
                placeholder="z. B. 84250"
                value={km}
                onChange={(e) => setKm(e.target.value)}
              />
            </Field>
          </div>
        )}
        {transit && (
          <>
            <Field label="Start">
              <input value={origin} list={placeNames} maxLength={500}
                placeholder="Abfahrtsort" onChange={(e) => setOrigin(e.target.value)} />
            </Field>
            <Field label="Ziel">
              <input
                value={destination}
                maxLength={500}
                list={placeNames}
                placeholder="Ankunftsort"
                onChange={(e) => setDestination(e.target.value)}
              />
            </Field>
            <datalist id={placeNames}>
              {[...new Set(data.places.map(place => place.title))].map(name => <option key={name} value={name} />)}
            </datalist>
            <Field label="Abfahrt">
              <input
                type="datetime-local"
                value={dep}
                onChange={(e) => {
                  setDep(e.target.value)
                  if (e.target.value) setDate(e.target.value.slice(0, 10))
                }}
              />
            </Field>
            <Field label="Ankunft">
              <input
                type="datetime-local"
                min={dep || undefined}
                value={arr}
                onChange={(e) => setArr(e.target.value)}
              />
            </Field>
          </>
        )}
        <MoneyFields
          label={paid ? 'Gezahlter Betrag' : 'Geplante Kosten'}
          optional={!paid}
          base={data.trip.currency}
          value={amount}
          onChange={setAmount}
        />
        {unitPrice && <p className="rr-field-note wide" role="status">{unitPrice} pro Liter</p>}
        <Field label="Bezeichnung" full>
          <input
            value={title}
            maxLength={180}
            placeholder={`Optional · sonst „${kinds[kind]}“`}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <div className="rr-m-field wide rr-m-checks rr-ride-checks">
          <label>
            <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> Erledigt
          </label>
          <label>
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Bezahlt
          </label>
        </div>
        <details className="rr-extra-fields wide" open={Boolean(item?.stop_id || item?.notes || item?.tags?.length)}>
          <summary>{data.places.length ? 'Stopp, Tags und Notizen' : 'Tags und Notizen'}</summary>
          {data.places.length > 7 && (
            <Field label="Stopp suchen" full
              hint={stopQuery.trim() ? (stops.length ? stops.length + ' Treffer' : 'Keine Treffer') : undefined}>
              <input type="search" aria-label="Stopp suchen" value={stopQuery} placeholder="Ort, Adresse oder Tag"
                onChange={event => setStopQuery(event.target.value)} />
            </Field>
          )}
          {data.places.length > 0 && (
            <Field full label="Zugehöriger Stopp">
              <Select value={stop} onChange={setStop}>
                <option value="">Ohne Zuordnung</option>
                {selectedStop && !stops.includes(selectedStop) && (
                  <option value={stop}>{selectedStop.title} · Aktuelle Auswahl</option>
                )}
                {stops.map(s => (
                  <option key={s.id} value={s.id}>{s.title}{s.address && ' · ' + s.address}</option>
                ))}
              </Select>
            </Field>
          )}
          <TagEditor value={tags} onChange={setTags} suggestions={tripTags(data)} />
          <Field full label="Notizen">
            <textarea rows={2} maxLength={16000} placeholder="Optional · Markdown möglich" value={notes} onChange={e => setNotes(e.target.value)} />
          </Field>
        </details>
      </div>
    </Modal>
  )
}

export default function Mobility({ startFuel, onHandled }: { startFuel: boolean; onHandled: () => void }) {
  const { data, save } = useTrip()
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all')
  const [kind, setKind] = useState('')
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<{ item?: Ride; initialKind?: string } | null>(null)
  const [remove, setRemove] = useState<Ride | null>(null)
  const [finish, setFinish] = useState<Ride | null>(null)
  const base = data.trip.currency
  const expenses = new Map(data.expenses.map(e => [e.id, e]))
  const places = new Map(data.places.map(place => [place.id, place.title]))
  const totals = { paid: 0, planned: 0 }
  let litres = 0
  let fuelCost = 0
  let paidLitres = 0
  const fuel = data.mobility.filter(r => r.kind === 'fuel' && r.done)
  for (const r of data.mobility) {
    const e = r.expense_id && expenses.get(r.expense_id)
    if (e) totals[e.status] += e.base_amount
    if (r.kind === 'fuel' && r.done && r.quantity) {
      litres += r.quantity
      if (e && e.status === 'paid') {
        paidLitres += r.quantity
        fuelCost += e.base_amount
      }
    }
  }
  const visible = data.mobility
    .filter(r => (!kind || r.kind === kind) && (filter === 'all' || r.done === (filter === 'done')))
    .sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1
      const time = (a.departure || a.date || '9999').localeCompare(b.departure || b.date || '9999')
      return (a.done ? -time : time) || b.id - a.id
    })
  const results = visible.filter(r => matchesSearch(query, r.title, kinds[r.kind], r.notes, r.date, todayLabel(r.date),
    r.origin, r.destination, r.departure, r.arrival, places.get(r.stop_id ?? 0), ...r.tags))
  const view = useTagView(results, data.mobility)
  const filtered = Boolean(query.trim() || kind || filter !== 'all' || view.active)
  const close = () => {
    setEditor(null)
    if (startFuel) onHandled()
  }
  return (
    <div className="rr-module ledger">
      <header className="rr-m-header">
        <h1>Auto &amp; Verkehr</h1>
        <div className="ledger-buttons">
          <button type="button" className="rr-m-button secondary" aria-label="Eintrag hinzufügen"
            onClick={() => setEditor({ initialKind: kind || 'ferry' })}>
            <Plus size={18} /> Eintrag
          </button>
          <button type="button" className="rr-m-button primary" onClick={() => setEditor({ initialKind: 'fuel' })}>
            <Fuel size={18} /> Tanken
          </button>
        </div>
      </header>
      <LedgerSummary label="Verkehrskosten" value={moneyLabel(totals.paid + totals.planned, base)}>
        <section className="ledger-box">
          <h2>Verkehrskosten</h2>
          <dl className="ledger-stats">
            <div><dt><i className="ledger-dot paid" />Bereits bezahlt</dt><dd>{moneyLabel(totals.paid, base)}</dd></div>
            <div><dt><i className="ledger-dot" />Noch geplant</dt><dd>{moneyLabel(totals.planned, base)}</dd></div>
          </dl>
        </section>
        <section className="ledger-box ledger-tank">
          <div className="ledger-heading">
            <h2>Tankbuch</h2>
            <button type="button" className="ledger-link" aria-pressed={kind === 'fuel'}
              onClick={() => { setKind(kind === 'fuel' ? '' : 'fuel'); setFilter('all'); setQuery(''); view.resetTag() }}>
              {kind === 'fuel' ? 'Alle Arten' : 'Nur Tankstopps'}
            </button>
          </div>
          <dl className="ledger-stats">
            <div><dt>{fuel.length === 1 ? '1 Tankstopp' : fuel.length + ' Tankstopps'}</dt><dd>{qty(litres)} l</dd></div>
            {paidLitres > 0 && <div><dt>Ø bezahlt pro Liter</dt><dd>{moneyLabel(fuelCost / paidLitres, base)}</dd></div>}
          </dl>
        </section>
      </LedgerSummary>
      <section className="rr-m-card ledger-list" aria-label="Fahrtenbuch">
        <div className="ledger-toolbar">
          <ListSearch items={visible.filter(view.matchesTag)} query={query} onQueryChange={setQuery} label="Fahrtenbuch durchsuchen"
            placeholder="Fahrt, Ort, Tag oder Notiz" title={item => item.title} />
          <LedgerFilter label="Alle Arten" options={kinds} value={kind} onChange={setKind} />
        </div>
        <div className="ledger-filters">
          <Tabs value={filter} onChange={setFilter} tabs={[
            { value: 'all', label: 'Alle' },
            { value: 'open', label: 'Offen' },
            { value: 'done', label: 'Erledigt' },
          ]} />
          {filtered && (
            <button className="ledger-link" type="button"
              onClick={() => { setKind(''); setQuery(''); setFilter('all'); view.resetTag() }}>
              <X size={14} /> Zurücksetzen
            </button>
          )}
        </div>
        <TaggedList view={view} query={query}
          emptyIcon={Gauge} emptyText={filtered ? 'Keine passenden Einträge gefunden.' :
            'Hier erscheinen deine Fahrten, Tankstopps und Verkehrskosten.'}>
          {r => {
            const e = r.expense_id ? expenses.get(r.expense_id) : undefined
            const route = [r.origin, r.destination].filter(Boolean).join(' → ')
            const details = [
              r.departure ? timeLabel(r.departure) : todayLabel(r.date),
              route || (r.kind === 'fuel' && r.quantity ? qty(r.quantity) + ' l' : kinds[r.kind]),
            ]
            return (
              <LedgerRow key={r.id} item={r} kind="mobility" icon={icons[r.kind] ?? CarFront}
                subtitle={details.join(' · ')} amount={e ? moneyLabel(e.base_amount, base) : undefined}
                status={e ? (e.status === 'paid' ? 'Bezahlt' : 'Geplant') : (r.done ? 'Erledigt' : 'Offen')}
                paid={e ? e.status === 'paid' : r.done}
                action={!r.done ? {
                  label: 'als erledigt markieren', caption: 'Abhaken', onClick: () => setFinish(r),
                } : undefined}
                onEdit={() => setEditor({ item: r })} onRemove={() => setRemove(r)}>
                <p>{kinds[r.kind]} · {r.done ? 'Erledigt' : 'Offen'}</p>
                {r.arrival && <p>Ankunft {timeLabel(r.arrival)}</p>}
                {r.odometer != null && <p>Kilometerstand {qty(r.odometer)} km</p>}
                {r.kind === 'fuel' && r.quantity && e && <p>{moneyLabel(e.amount / r.quantity, e.currency)} pro Liter</p>}
                {r.stop_id && <LedgerLink kind="stop" id={r.stop_id}>{places.get(r.stop_id) ?? 'Ort öffnen'}</LedgerLink>}
                {e && <LedgerLink kind="expense" id={e.id}>
                  {e.currency !== base && moneyLabel(e.amount, e.currency) + ' · '}Buchung öffnen
                </LedgerLink>}
              </LedgerRow>
            )
          }}
        </TaggedList>
      </section>
      {(editor || startFuel) && (
        <RideForm item={editor?.item} initialKind={startFuel ? 'fuel' : editor?.initialKind} onClose={close} />
      )}
      {finish && (
        <Modal
          title="Eintrag abhaken"
          save="Als erledigt markieren"
          onClose={() => setFinish(null)}
          onSubmit={async () => {
            await save(`mobility/${finish.id}`, 'PATCH', { done: true }, 'Eintrag abgehakt.')
            setFinish(null)
          }}
        >
          <p>„{finish.title}“ als erledigt markieren?</p>
          {finish.expense_id && !finish.paid && <p className="rr-field-note">Die Zahlung bleibt unter Finanzen als geplant vermerkt.</p>}
        </Modal>
      )}{' '}
      {remove && (
        <Modal
          title="Mobilitätseintrag löschen?"
          save="Löschen"
          danger
          onClose={() => setRemove(null)}
          onSubmit={async () => {
            await save(`mobility/${remove.id}`, 'DELETE', undefined, 'Eintrag gelöscht.')
            setRemove(null)
          }}
        >
          <p>„{remove.title}“ {remove.expense_id ? 'mit der zugehörigen Buchung ' : ''}entfernen?</p>
        </Modal>
      )}
    </div>
  )
}
