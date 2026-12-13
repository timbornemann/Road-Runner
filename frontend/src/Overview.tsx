import { useState } from 'react'
import {
  MapPinCheck,
  ArrowRight,
  BedDouble,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  Compass,
  Flag,
  Fuel,
  MapPin,
  MapPinned,
  Mountain,
  Navigation,
  PackageCheck,
  Pencil,
  Route as RouteIcon,
  ShoppingBasket,
  Tent,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { TripMap } from './TripMap'
import './route.css'
import Markdown from './Markdown'
import { activeRoute, localDate, money, navUrl, tripDates, type Stop, type TripData } from './shared'
import { tripStatus } from './Trips'

export type Page = 'overview' | 'notebook' | 'places' | 'route' | 'journal' | 'purchases' | 'pantry' | 'finance' | 'mobility'
type Actions = {
  data: TripData
  compact: boolean
  go: (page: Page) => void
  quick: (kind: 'expense' | 'fuel' | 'shopping') => void
  edit: () => void
  editBudget: () => void
  openStop: (id: number) => void
}
const stopTitles = { sight: 'Sehenswürdigkeit', sleep: 'Schlafplatz', stop: 'Reiseziel' }
function Stat({
  icon: Icon,
  label,
  value,
  detail,
  tone,
  onClick,
}: {
  icon: LucideIcon
  label: string
  value: string
  detail: string
  tone: string
  onClick: () => void
}) {
  return (
    <button onClick={onClick} className="stat-card">
      <span className="stat-head">
        <span className={'icon-tile ' + tone}>
          <Icon size={18} />
        </span>
        <span>{label}</span>
      </span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </button>
  )
}
function CaptureActions({ quick }: Pick<Actions, 'quick'>) {
  return (
    <div className="capture-actions">
      <button className="btn btn-primary" onClick={() => quick('expense')}>
        <Wallet size={17} /> Ausgabe erfassen
      </button>
      <button className="btn btn-secondary" onClick={() => quick('fuel')}>
        <Fuel size={17} /> Tanken
      </button>
    </div>
  )
}
function dateHint(date: string | null) {
  if (!date) return 'Flexibel'
  if (date === localDate()) return 'Heute'
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (date === localDate(tomorrow)) return 'Morgen'
  return new Date(date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
}
function dayNumber(date: string) {
  return Date.parse(date + 'T00:00:00Z') / 86_400_000
}

export default function Overview({ data, compact, go, quick, edit, editBudget, openStop }: Actions) {
  const { trip, expenses } = data
  const [mapStop, setMapStop] = useState<Stop | null>(null)
  const today = localDate()
  const itinerary = activeRoute(data)
  const nextStops = itinerary.filter((s) => !s.done)
  const next = nextStops[0]
  const sleep =
    itinerary.find(
      (s) => s.kind === 'sleep' && s.date && s.date <= today && s.end_date && today < s.end_date,
    ) ?? nextStops.find((s) => s.kind === 'sleep')
  const amounts = { paid: 0, planned: 0 }
  for (const expense of expenses) amounts[expense.status] += Math.round(expense.base_amount * 100)
  const paid = amounts.paid / 100
  const planned = amounts.planned / 100
  const free = (Math.round(trip.budget * 100) - amounts.paid - amounts.planned) / 100
  const denom = Math.max(trip.budget, paid + planned, 1)
  const paidPct = (paid / denom) * 100,
    plannedPct = (planned / denom) * 100
  const open = data.shopping.filter((s) => !s.done && s.quantity > 0).length
  const day = trip.start_date ? dayNumber(today) - dayNumber(trip.start_date) + 1 : 0
  const duration =
    trip.start_date && trip.end_date ? dayNumber(trip.end_date) - dayNumber(trip.start_date) + 1 : 0
  const status = tripStatus(trip)
  const unplanned = data.places.length - new Set(data.visits.map(v => v.place_id)).size
  const daysUntil = trip.start_date && status === 'In Planung' ? 1 - day : 0
  const categories: [string, number, string][] = [
    ['Bereits bezahlt', paid, 'paid'],
    ['Noch geplant', planned, 'planned'],
    ['Verfügbar', free, 'free'],
  ]
  return (
    <div className="overview">
      <div className="overview-title">
        <h1>Reiseübersicht</h1>
        {!compact && <CaptureActions quick={quick} />}
      </div>
      <div className="overview-summary">
        <section className={'trip-hero' + (trip.is_demo ? '' : ' personal-hero')} aria-label="Aktuelle Reise">
          <div className="hero-body">
            <div className="hero-status">
              <span />
              {daysUntil ? (daysUntil === 1 ? 'Abreise morgen' : `Abreise in ${daysUntil} Tagen`) : status}
            </div>
            <h2>{trip.name}</h2>
            <div className="hero-meta">
              {trip.region && (
                <span>
                  <MapPin />
                  {trip.region}
                </span>
              )}
              <span>
                <CalendarDays />
                {tripDates(trip)}
              </span>
            </div>
          </div>
          <button className="hero-edit" aria-label="Reise bearbeiten" title="Reise bearbeiten" onClick={edit}>
            <Pencil size={16} />
          </button>
          {trip.is_demo && <span className="demo-mark">Beispielreise</span>}
        </section>
        {compact && (
          <div className="mobile-overview-actions">
            {next && (
              <a className="mobile-next-stop" href={navUrl(next)} target="_blank" rel="noreferrer"
                aria-label={'Navigation starten zu ' + next.title}>
                <span className="next-stop-icon"><Navigation size={20} /></span>
                <span><small>Nächster Stopp{next.date && ' · ' + dateHint(next.date)}{next.time ? ' · ' + next.time.slice(0, 5) : ''}</small>
                  <strong>{next.title}</strong></span>
                <ArrowRight size={18} />
              </a>
            )}
            <CaptureActions quick={quick} />
          </div>
        )}
        <div className="stats-grid">
          <Stat
            icon={CalendarDays}
            label="Reisetage"
            tone="peach"
            value={status === 'Unterwegs' && day > 0 ? 'Tag ' + day : duration ? String(duration) : 'Offen'}
            detail={
              duration
                ? status === 'Unterwegs'
                  ? 'von ' + duration + ' Reisetagen'
                  : 'Tage insgesamt'
                : 'Zeitraum festlegen'
            }
            onClick={edit}
          />
          <Stat
            icon={RouteIcon}
            label="Routenstopps"
            tone="sage"
            value={String(itinerary.length)}
            detail={itinerary.filter((s) => s.done).length + ' bereits besucht'}
            onClick={() => go('route')}
          />
          <Stat
            icon={Wallet}
            label={free < 0 ? 'Über Budget' : 'Freies Budget'}
            tone={free < 0 ? 'warning' : 'gold'}
            value={money(Math.abs(free), trip.currency)}
            detail="nach geplanten Ausgaben"
            onClick={() => go('finance')}
          />
          <Stat
            icon={ShoppingBasket}
            label="Einkaufsliste"
            tone="blue"
            value={String(open)}
            detail={open === 1 ? 'offener Artikel' : 'offene Artikel'}
            onClick={() => quick('shopping')}
          />
        </div>
      </div>
      <div className="overview-columns">
        <section className="panel dash-panel">
          <header className="panel-heading">
            <div className="heading-pack">
              <span className="heading-icon">
                <RouteIcon size={19} />
              </span>
              <h2>Nächste Stopps</h2>
            </div>
            <button className="text-link" onClick={() => go('route')}>
              Zur Route
              <ArrowRight size={15} />
            </button>
          </header>
          <div className="timeline">
            {nextStops.slice(0, 3).map((stop) => {
              const Icon = stop.kind === 'sleep' ? Tent : stop.kind === 'sight' ? Mountain : Flag
              return (
                <div className="timeline-row" key={stop.id}>
                  <span className={'timeline-node pin-' + stop.kind}>
                    <Icon size={18} />
                  </span>
                  <button className="timeline-text" onClick={() => openStop(stop.id)}
                    aria-label={'Stopp öffnen · ' + stop.title}>
                    <small>
                      {dateHint(stop.date)}
                      {stop.time && ' · ' + stop.time.slice(0, 5) + ' Uhr'}
                    </small>
                    <strong>{stop.title}</strong>
                    <span>{stopTitles[stop.kind]}</span>
                  </button>
                  <a
                      className="nav-circle"
                      title={'Navigation zu ' + stop.title}
                      aria-label={'Navigation zu ' + stop.title}
                      target="_blank"
                      rel="noreferrer"
                      href={navUrl(stop)}
                    >
                      <Navigation size={16} />
                  </a>
                </div>
              )
            })}
            {!next && (
              <p className="empty-inline">
                {itinerary.length
                  ? 'Du hast alle Stopps deiner Route besucht.'
                  : 'Füge deiner Route den ersten Stopp hinzu. Ein Datum kannst du später festlegen.'}
              </p>
            )}
          </div>
        </section>
        <section className="panel dash-panel">
          <header className="panel-heading">
            <div className="heading-pack">
              <span className="heading-icon">
                <CircleDollarSign size={19} />
              </span>
              <h2>Reisebudget</h2>
            </div>
            <button className="text-link" onClick={() => go('finance')}>
              Details
              <ArrowRight size={15} />
            </button>
          </header>
          <div className="budget-summary">
            <div>
              <p>Gesamtbudget</p>
              <strong>{money(trip.budget, trip.currency)}</strong>
            </div>
            <button type="button" className="text-link" onClick={editBudget}>
              <Pencil size={14} /> {trip.budget ? 'Budget ändern' : 'Budget festlegen'}
            </button>
          </div>
          <div
            className="budget-track"
            role="img"
            aria-label={
              'Bezahlt: ' + money(paid, trip.currency) + ', geplant: ' + money(planned, trip.currency)
            }
          >
            <i style={{ width: paidPct + '%' }} />
            <i style={{ width: plannedPct + '%' }} />
          </div>
          <div className="budget-legend">
            {categories.map(([label, val, tone]) => (
              <div key={label}>
                <span>
                  <i className={'legend-dot ' + tone} />
                  {label}
                </span>
                <strong className={val < 0 ? 'text-danger' : undefined}>{money(val, trip.currency)}</strong>
              </div>
            ))}
          </div>
        </section>
        <section className="panel dash-panel">
          <header className="panel-heading">
            <div className="heading-pack">
              <span className="heading-icon">
                <MapPinned size={19} />
              </span>
              <h2>Routenkarte</h2>
            </div>
            <a className="text-link" href="#route/map">
              Karte öffnen
              <ArrowRight size={15} />
            </a>
          </header>
          <div className="dashboard-map">
            <TripMap stops={itinerary} onSelect={setMapStop} />
          </div>
          {mapStop && (
            <div className="map-action">
              <strong>{mapStop.title}</strong>
              <a className="text-link" href={navUrl(mapStop)} target="_blank" rel="noreferrer">
                Navigieren
                <Navigation size={15} />
              </a>
            </div>
          )}
        </section>
        <section className="panel dash-panel">
          <header className="panel-heading">
            <div className="heading-pack">
              <span className="heading-icon">
                <Compass size={19} />
              </span>
              <h2>Unterwegs</h2>
            </div>
          </header>
          <div className="travel-actions">
            <button onClick={() => sleep ? openStop(sleep.id) : go('route')}>
              <BedDouble />
              <span>
                <small>Nächster Schlafplatz</small>
                <strong>{sleep?.title || 'Schlafplatz planen'}</strong>
              </span>
              <ChevronRight />
            </button>
            <button onClick={() => go('purchases')}>
              <PackageCheck />
              <span>
                <small>Anschaffungen</small>
                <strong>{data.purchases.filter((p) => !p.done).length} offen</strong>
              </span>
              <ChevronRight />
            </button>
            <button onClick={() => go('places')}>
              <MapPinCheck />
              <span>
                <small>Ortssammlung</small>
                <strong>{!data.places.length ? 'Orte entdecken' : unplanned ? unplanned + ' noch ohne Stopp' : 'Alle eingeplant'}</strong>
              </span>
              <ChevronRight />
            </button>
          </div>
        </section>
      </div>
      {trip.description?.trim() && (
        <details className="panel trip-notes">
          <summary>Reisenotizen</summary>
          <Markdown text={trip.description} />
        </details>
      )}
    </div>
  )
}
