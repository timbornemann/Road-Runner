import { BedDouble, BookOpen, Check, MapPin, Navigation, Undo2 } from 'lucide-react'
import { dateLabel, localDate, navUrl, type Stop } from './shared'
import { useQuickActions, type QuickAction } from './QuickActions'

interface Props {
  route: Stop[]
  recentVisitId: number | null
  working: boolean
  onOpen: (stop: Stop) => void
  onDone: (stop: Stop) => void
  onJournal: (stop: Stop) => void
  actions: (stop: Stop) => QuickAction[]
}

function when(stop: Stop) {
  const day = stop.date === localDate() ? 'Heute' : stop.date && dateLabel(stop.date)
  return [day, stop.time?.slice(0, 5)].filter(Boolean).join(' · ') || 'Flexibel'
}

export default function TravelView({ route, recentVisitId, onOpen, onDone, onJournal, actions, working }: Props) {
  const quick = useQuickActions()
  const today = localDate()
  const pending = route.filter((stop) => !stop.done)
  const next = pending[0]
  const last =
    route.find((stop) => stop.id === recentVisitId && stop.done) ?? route.filter((stop) => stop.done).at(-1)
  const sleep =
    route.find(
      (stop) => stop.kind === 'sleep' && stop.date && stop.date <= today && stop.end_date && today < stop.end_date,
    ) ?? pending.find((stop) => stop.kind === 'sleep')
  const later = pending.slice(1).filter((stop) => stop !== sleep)

  function row(stop: Stop) {
    return (
      <div
        className="rr-travel-row"
        key={stop.id}
        onContextMenu={(event) => quick.open(event, actions(stop), stop.title)}
      >
        <button type="button" className="rr-travel-place" onClick={() => onOpen(stop)}>
          <strong>{stop.title}</strong>
          <small>
            {when(stop)}
            {stop.end_date ? ' bis ' + dateLabel(stop.end_date) : ''}
          </small>
        </button>
        <a
          className="btn-icon"
          href={navUrl(stop)}
          target="_blank"
          rel="noreferrer"
          aria-label={'Navigation zu ' + stop.title}
        >
          <Navigation size={17} />
        </a>
        {quick.button(actions(stop), stop.title)}
      </div>
    )
  }
  return (
    <section className="rr-travel" aria-label="Unterwegs">
      {next ? (
        <div className="rr-travel-next" onContextMenu={(event) => quick.open(event, actions(next), next.title)}>
          <div className="rr-travel-label">
            <h2>{next.kind === 'sleep' ? 'Nächster Schlafplatz' : 'Nächster Stopp'}</h2>
            {quick.button(actions(next), next.title)}
          </div>
          <button type="button" className="rr-travel-place" onClick={() => onOpen(next)}>
            <strong>{next.title}</strong>
            <small>{when(next)}</small>
            {next.address && (
              <span>
                <MapPin size={14} /> {next.address}
              </span>
            )}
          </button>
          <div className="rr-travel-buttons">
            <a className="btn btn-primary" href={navUrl(next)} target="_blank" rel="noreferrer">
              <Navigation size={16} /> Navigation
            </a>
            <button type="button" className="btn btn-secondary" disabled={working} onClick={() => onDone(next)}>
              <Check size={17} /> Besucht
            </button>
          </div>
        </div>
      ) : (
        <p className="rr-travel-next">Du hast alle Stopps der aktiven Route besucht.</p>
      )}
      {sleep && sleep !== next && (
        <div>
          <h2>
            <BedDouble size={17} /> Schlafplatz
          </h2>
          {row(sleep)}
        </div>
      )}
      {last && (
        <div className="rr-travel-last">
          <h2>Besucht · {last.title}</h2>
          <div className="rr-travel-buttons">
            <button className="text-link" onClick={() => onJournal(last)}>
              <BookOpen size={16} /> Ins Tagebuch
            </button>
            <button className="text-link" disabled={working} onClick={() => onDone(last)}>
              <Undo2 size={16} /> Wieder öffnen
            </button>
          </div>
        </div>
      )}
      {later.length > 0 && (
        <div>
          <h2>
            Danach · {later.length} {later.length === 1 ? 'Stopp' : 'Stopps'}
          </h2>
          {later.map(row)}
        </div>
      )}
      {quick.menu}
    </section>
  )
}
