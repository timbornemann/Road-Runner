import { useState, type FormEvent } from 'react'
import { ArrowRight, CalendarDays, Check, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, dateLabel, localDate, Modal, money, type Trip, type TripData } from './shared'
import { matchesSearch } from './search'

export function tripStatus(trip: Trip) {
  const today = localDate()
  if (trip.end_date && trip.end_date < today) return 'Abgeschlossen'
  if (trip.start_date && trip.start_date <= today && (!trip.end_date || today <= trip.end_date))
    return 'Unterwegs'
  return 'In Planung'
}
export function tripDates(trip: Trip) {
  if (trip.start_date && trip.end_date) {
    const format = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
    return format.formatRange(new Date(trip.start_date + 'T12:00:00'), new Date(trip.end_date + 'T12:00:00'))
  }
  return trip.start_date
    ? 'Ab ' + dateLabel(trip.start_date)
    : trip.end_date
      ? 'Bis ' + dateLabel(trip.end_date)
      : 'Zeitraum offen'
}
export function TripChooser({
  trips,
  selected,
  choose,
  edit,
  create,
  close,
}: {
  trips: Trip[]
  selected?: number
  choose: (id: number) => void
  edit: (trip: Trip) => void
  create: () => void
  close: () => void
}) {
  const [query, setQuery] = useState('')
  const visible = trips.filter(trip => matchesSearch(query, trip.name, trip.region, tripStatus(trip), tripDates(trip)))
  const archived = visible.filter(trip => tripStatus(trip) === 'Abgeschlossen')
  const active = visible.filter(trip => tripStatus(trip) !== 'Abgeschlossen')
  function choice(trip: Trip) {
    return (
      <div className="trip-choice" key={trip.id}>
        <button onClick={() => choose(trip.id)} className="trip-choice-main" aria-current={trip.id === selected || undefined}>
          <span className="trip-symbol"><MapPin size={20} /></span>
          <span>
            <strong>{trip.name}</strong>
            <small>{trip.region && trip.region + ' · '}{tripDates(trip)}</small>
            <small>{tripStatus(trip)}{trip.is_demo ? ' · Beispielreise' : ''}</small>
          </span>
          {trip.id === selected ? <Check size={17} /> : <ArrowRight size={17} />}
        </button>
        <button className="btn-icon" title="Reise bearbeiten" aria-label={trip.name + ' bearbeiten'} onClick={() => edit(trip)}>
          <Pencil size={16} />
        </button>
      </div>
    )
  }
  return (
    <Modal title="Meine Reisen" onClose={close}>
      {trips.length > 3 && (
        <label className="field trip-search">
          <input type="search" aria-label="Reisen durchsuchen" placeholder="Reisename, Region oder Jahr"
            value={query} onChange={event => setQuery(event.target.value)} />
        </label>
      )}
      <div className="trip-list">
        {active.map(choice)}
        {archived.length > 0 && (
          <details className="trip-archive" open={Boolean(query.trim()) || !active.length || archived.some(t => t.id === selected)}>
            <summary>Vergangene Reisen ({archived.length})</summary>
            {archived.map(choice)}
          </details>
        )}
        {!visible.length && <p role="status">Keine Reise gefunden.</p>}
      </div>
      <div className="actions">
        <button className="btn btn-primary" onClick={create}>
          <Plus size={16} />
          Neue Reise
        </button>
      </div>
    </Modal>
  )
}
export function BudgetEditor({ data, close, saved }: { data: TripData; close: () => void; saved: () => Promise<void> }) {
  const { trip, expenses } = data
  const [value, setValue] = useState(String(trip.budget))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const committed = expenses.reduce((sum, expense) => sum + Math.round(expense.base_amount * 100), 0)
  const available = (Math.round(Number(value) * 100) - committed) / 100
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await api('/api/trips/' + trip.id, 'PATCH', { budget: Number(value) })
      await saved()
    } catch (reason) {
      setError((reason as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal title="Reisebudget ändern" onClose={() => { if (!busy) close() }}>
      <form onSubmit={submit}>
        <label className="field">
          Gesamtbudget ({trip.currency})
          <input type="number" inputMode="decimal" min="0" step="0.01" value={value}
            required onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} />
        </label>
        <div className="trip-budget-preview" aria-live="polite">
          <span>Bezahlt und geplant <strong>{money(committed / 100, trip.currency)}</strong></span>
          {value && <span className={available < 0 ? 'text-danger' : ''}>
            {available < 0 ? 'Über Budget' : 'Verfügbar'} <strong>{money(Math.abs(available), trip.currency)}</strong>
          </span>}
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>Abbrechen</button>
          <button className="btn btn-primary" disabled={busy}>Budget speichern</button>
        </div>
      </form>
    </Modal>
  )
}
export function TripEditor({
  trip,
  close,
  saved,
  removed,
}: {
  trip?: Trip
  close: () => void
  saved: (id: number) => Promise<void>
  removed: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [start, setStart] = useState(trip?.start_date || '')
  const currencyCodes = Array.from(
    new Set([
      trip?.currency || 'EUR',
      'EUR',
      'CHF',
      'NOK',
      'SEK',
      'DKK',
      'GBP',
      'USD',
      'CAD',
      'ISK',
      'PLN',
      'CZK',
      'HUF',
      'JPY',
      'AUD',
      ...Intl.supportedValuesOf('currency'),
    ]),
  )
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const payload = {
        name: String(form.get('name')).trim(),
        region: String(form.get('region')).trim(),
        description: String(form.get('description') ?? ''),
        start_date: start || null,
        end_date: form.get('end') || null,
        budget: Number(form.get('budget')),
        currency: form.get('currency'),
      }
      const result = await api<Trip>(
        trip ? '/api/trips/' + trip.id : '/api/trips',
        trip ? 'PATCH' : 'POST',
        payload,
      )
      await saved(result.id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!trip || busy) return
    setBusy(true)
    setError('')
    try {
      await api('/api/trips/' + trip.id, 'DELETE')
      await removed()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={deleting ? 'Reise löschen?' : trip ? 'Reise bearbeiten' : 'Neue Reise'}
      onClose={() => {
        if (!busy) close()
      }}
    >
      {deleting ? (
        <>
          <p>„{trip?.name}“ und alle zugehörigen Stopps, Vorräte und Buchungen werden dauerhaft gelöscht.</p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button className="btn btn-secondary" disabled={busy} onClick={() => setDeleting(false)}>
              Abbrechen
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={remove}>
              Reise löschen
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="field wide">
              Reisename
              <input
                name="name"
                required
                maxLength={160}
                defaultValue={trip?.name}
                placeholder="z. B. Mit dem Camper nach Schweden"
              />
            </label>
            <label className="field wide">
              Region oder Reiseziel
              <input name="region" defaultValue={trip?.region} placeholder="z. B. Südschweden" />
            </label>
            <label className="field">
              Beginn
              <input name="start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="field">
              Ende
              <input name="end" type="date" min={start || undefined} defaultValue={trip?.end_date || ''} />
            </label>
            <label className="field">
              Reisebudget
              <input
                name="budget"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                defaultValue={trip?.budget ?? 0}
              />
            </label>
            <label className="field">
              Basiswährung
              <select name="currency" defaultValue={trip?.currency || 'EUR'}>
                {currencyCodes.map((code) => (
                  <option key={code}>{code}</option>
                ))}
              </select>
            </label>
            <label className="field wide">
              Notizen
              <textarea name="description" rows={2} placeholder="Markdown möglich" defaultValue={trip?.description} />
            </label>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            {trip && (
              <button
                type="button"
                className="btn text-danger push-left"
                disabled={busy}
                onClick={() => setDeleting(true)}
              >
                <Trash2 size={16} />
                Löschen
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>
              Abbrechen
            </button>
            <button className="btn btn-primary" disabled={busy}>
              {trip ? <Check size={16} /> : <CalendarDays size={16} />} {trip ? 'Speichern' : 'Reise anlegen'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
