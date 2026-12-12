import { useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowRight, CalendarDays, Check, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, dateLabel, localDate, Modal, money, type Trip, type TripData } from './shared'
import { matchesSearch } from './search'
import './form-fields.css'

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
    <Modal title="Reisebudget ändern" onClose={close} busy={busy}>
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
  const [draft, setDraft] = useState({
    name: trip?.name ?? '',
    region: trip?.region ?? '',
    description: trip?.description ?? '',
    start: trip?.start_date ?? '',
    end: trip?.end_date ?? '',
    budget: String(trip?.budget ?? 0),
    currency: trip?.currency || 'EUR',
  })
  const days = (Date.parse(draft.end) - Date.parse(draft.start)) / 86_400_000 + 1
  function field(name: keyof typeof draft) {
    return {
      name,
      value: draft[name],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
        setDraft({ ...draft, [name]: event.target.value }),
    }
  }
  const [currencyCodes] = useState(() => Array.from(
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
  ))
  function showDeleteConfirmation(visible: boolean) {
    setError('')
    setDeleting(visible)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const payload = {
        name: draft.name.trim(),
        region: draft.region.trim(),
        description: draft.description,
        start_date: draft.start || null,
        end_date: draft.end || null,
        budget: Number(draft.budget),
        currency: draft.currency,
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
      onClose={deleting ? () => showDeleteConfirmation(false) : close}
      busy={busy}
    >
      {deleting ? (
        <>
          <p>„{trip?.name}“ wird mit allen Orten, Notizen, Tagebucheinträgen, Medien und Buchungen dauerhaft gelöscht.</p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button className="btn btn-secondary" disabled={busy} onClick={() => showDeleteConfirmation(false)}>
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
                {...field('name')}
                required
                pattern=".*\S.*"
                maxLength={160}
                placeholder="z. B. Mit dem Camper nach Schweden"
              />
            </label>
            <label className="field wide">
              Region oder Reiseziel
              <input {...field('region')} maxLength={500} placeholder="z. B. Südschweden" />
            </label>
            <div className="rr-field-pair rr-trip-period wide">
              <label className="field">
                Beginn
                <input {...field('start')} type="date" />
              </label>
              <label className="field">
                Ende
                <input {...field('end')} type="date" min={draft.start || undefined} />
              </label>
            </div>
            <div className="rr-amount-pair wide">
              <label className="field">
                Reisebudget
                <input {...field('budget')} type="number" inputMode="decimal" min="0" step="0.01"
                  required onFocus={event => event.target.select()} />
              </label>
              <label className="field">
                Basiswährung
                <select {...field('currency')}>
                  {currencyCodes.map((code) => (
                    <option key={code}>{code}</option>
                  ))}
                </select>
              </label>
            </div>
            <p className="rr-field-note wide" role="status">
              {days > 0 ? (
                <>
                  {days === 1 ? '1 Reisetag' : days + ' Reisetage'}
                  {Number(draft.budget) > 0 && ' · ' + money(Number(draft.budget) / days, draft.currency) + ' pro Tag'}
                </>
              ) : draft.start && draft.end ? 'Das Ende liegt vor dem Beginn.' : 'Du kannst den Reisezeitraum offen lassen.'}
            </p>
            <label className="field wide">
              Notizen
              <textarea {...field('description')} maxLength={16000} rows={2} placeholder="Optional · Markdown möglich" />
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
                onClick={() => showDeleteConfirmation(true)}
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
