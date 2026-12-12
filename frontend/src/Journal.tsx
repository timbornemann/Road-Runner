import { useQuickActions, type QuickAction } from './QuickActions'
import { NotebookBacklinks, useNotebookNavigation } from './NotebookNavigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  Feather,
  Heart,
  Map as MapIcon,
  MapPin,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { api, dateLabel, localDate, Modal, type Stop, type TripData } from './shared'
import { JournalEditor } from './JournalEditor'
import Markdown from './Markdown'
import { FavoritePlaces, JournalMap, JournalPlaceDetail } from './JournalPlaces'
import type { JournalEntry } from './journal-types'
import { searchMatcher } from './search'
import './journal.css'

const tabs = [
  { name: 'Tagebuch', Icon: BookOpen },
  { name: 'Reisekarte', Icon: MapIcon },
  { name: 'Lieblingsplätze', Icon: Heart },
] as const
type Tab = (typeof tabs)[number]['name']
type Editor = { entry?: JournalEntry; initialDate?: string; initialStop?: Stop }

function germanDate(day: string, options: Intl.DateTimeFormatOptions) {
  return new Date(day + 'T12:00:00').toLocaleDateString('de-DE', options)
}

function JournalNote({
  entry,
  data,
  edit,
  remove,
  open,
}: {
  entry: JournalEntry
  data: TripData
  edit: () => void
  remove: () => void
  open: (stop: Stop) => void
}) {
  const quick = useQuickActions()
  const title = entry.title || 'Tagebucheintrag'
  const actions: QuickAction[] = [
    { label: 'Eintrag bearbeiten', icon: Pencil, onClick: edit },
    { label: 'Eintrag löschen', icon: Trash2, danger: true, onClick: remove },
  ]
  return (
    <article className="journal-note" aria-label={title} onContextMenu={event => {
      if (!(event.target as Element).closest('video')) quick.open(event, actions, title)
    }}>
      {quick.menu}
      <header>
        {entry.title && <h3>{entry.title}</h3>}
        <div className="journal-note-actions">
          <button
            className="btn-icon"
            aria-label="Eintrag bearbeiten"
            title="Eintrag bearbeiten"
            onClick={edit}
          >
            <Pencil size={15} />
          </button>
          {quick.button(actions, title)}
        </div>
      </header>
      <div className="journal-note-body">
        {entry.text && <Markdown text={entry.text} className="journal-prose" />}
        {entry.media.length > 0 && (
          <div className="journal-gallery">
            {entry.media.map((media) => (
              <figure key={media.id}>
                {media.mime_type.startsWith('video/') ? (
                  <video controls playsInline preload="metadata" aria-label={media.filename} src={media.url} />
                ) : (
                  <a
                    href={media.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={media.filename + ' in Originalgröße öffnen'}
                  >
                    <img loading="lazy" alt={media.filename} src={media.url} />
                  </a>
                )}
                <figcaption>
                  <span>{media.filename}</span>
                  <a
                    href={media.url}
                    download={media.filename}
                    aria-label={media.filename + ' herunterladen'}
                    title="Originaldatei herunterladen"
                  >
                    <Download size={14} />
                  </a>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
      {entry.stop_ids.length > 0 && (
        <div className="journal-place-links">
          {entry.stop_ids.map((id) => {
            const stop = data.stops.find((item) => item.id === id)
            return (
              stop && (
                <button key={id} onClick={() => open(stop)}>
                  <MapPin size={13} />
                  {stop.title}
                  {data.favorite_stop_ids.includes(id) && <Heart size={11} fill="currentColor" />}
                </button>
              )
            )
          })}
        </div>
      )}
      <NotebookBacklinks target={{kind: 'journal', id: entry.id}} />
    </article>
  )
}

export default function Journal({
  data,
  reload,
  notify,
  initialStop,
}: {
  data: TripData
  reload: () => Promise<void>
  notify: (message: string) => void
  initialStop?: Stop
}) {
  const [tab, setTab] = useState<Tab>('Tagebuch')
  const [query, setQuery] = useState('')
  const { target } = useNotebookNavigation()
  const [chosenDay, setChosenDay] = useState(() => target?.kind === 'journal' ? data.journal_entries.find(e => e.id === target.id)?.date ?? '' : '')
  const [editor, setEditor] = useState<Editor | null>(initialStop ? { initialStop } : null)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [deleteEntry, setDeleteEntry] = useState<JournalEntry | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const dayPicker = useRef<HTMLSelectElement>(null)
  const dayIndex = useRef<HTMLElement>(null)
  const reading = useRef<HTMLElement>(null)
  const { trip, journal_entries: entries } = data
  const searching = Boolean(query.trim())
  const placeNames = useMemo(() => new Map(data.places.map(place => [place.id, place.title])), [data.places])
  const matches = searchMatcher(query)
  const filtered = !searching ? entries : entries.filter(entry => matches(
    entry.title, entry.text, entry.date, entry.date.split('-').reverse().join('.'),
    germanDate(entry.date, { dateStyle: 'full' }),
    ...entry.stop_ids.map(id => placeNames.get(id) ?? ''),
    ...entry.media.map(media => media.filename),
  ))
  const days = new Map<string, JournalEntry[]>()
  for (const entry of filtered) {
    const day = days.get(entry.date)
    if (day) day.push(entry)
    else days.set(entry.date, [entry])
  }
  const dates = [...days.keys()].sort()
  const activeDay = dates.includes(chosenDay) ? chosenDay : dates.at(-1) || ''
  const index = dates.indexOf(activeDay)
  const dayEntries = days.get(activeDay) ?? []
  const detail = data.stops.find((stop) => stop.id === detailId)

  useEffect(() => {
    const nav = dayIndex.current
    const active = nav?.querySelector('button[aria-current]')
    if (!nav || !active) return
    const row = active.getBoundingClientRect()
    const bounds = nav.getBoundingClientRect()
    if (row.top < bounds.top) nav.scrollTop += row.top - bounds.top
    else if (row.bottom > bounds.bottom) nav.scrollTop += row.bottom - bounds.bottom
  }, [activeDay, tab, query])

  function changeSearch(value: string) {
    if (!value.trim() && activeDay) setChosenDay(activeDay)
    setQuery(value)
  }

  function readDay(day: string, fromFooter = false) {
    setChosenDay(day)
    setTab('Tagebuch')
    setDetailId(null)
    if (fromFooter) {
      requestAnimationFrame(() => {
        const target = dayPicker.current?.getClientRects().length ? dayPicker.current : reading.current
        target?.focus({ preventScroll: true })
        reading.current?.scrollIntoView({ block: 'start' })
      })
    }
  }
  async function confirmDelete() {
    if (!deleteEntry || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await api('/api/trips/' + trip.id + '/journal/' + deleteEntry.id, 'DELETE')
      await reload()
      setDeleteEntry(null)
      notify('Eintrag gelöscht')
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Löschen fehlgeschlagen.')
    } finally {
      setDeleting(false)
    }
  }
  return (
    <section className="journal-page">
      <header className="journal-heading">
        <h1>Reisetagebuch</h1>
        <button
          className="btn btn-primary"
          aria-label="Eintrag schreiben"
          onClick={() => setEditor({ initialDate: localDate() })}
        >
          <Feather size={17} />
          <span className="journal-write-label">Eintrag schreiben</span>
          <span className="journal-write-short">Schreiben</span>
        </button>
      </header>
      <div className="journal-toolbar">
        <nav className="journal-tabs" aria-label="Tagebuchansichten">
          {tabs.map(({ name, Icon }) => (
            <button key={name} aria-current={name === tab ? 'page' : undefined} onClick={() => setTab(name)}>
              <Icon size={16} />
              {name}
            </button>
          ))}
        </nav>
        {tab === 'Tagebuch' && (entries.length > 0 || searching) && (
          <label className="journal-search">
            <Search size={17} />
            <input type="search" aria-label="Reisetagebuch durchsuchen" placeholder="Einträge, Orte oder Datum"
              value={query} onChange={event => changeSearch(event.target.value)} />
          </label>
        )}
      </div>
      {tab === 'Tagebuch' && searching && (
        <div className="journal-results">
          <span role="status">
            {filtered.length
              ? `${filtered.length} ${filtered.length === 1 ? 'Eintrag' : 'Einträge'} an ${days.size} ${days.size === 1 ? 'Tag' : 'Tagen'}`
              : 'Keine Treffer'}
          </span>
          <button className="text-link" onClick={() => changeSearch('')}>
            <X size={15} /> Suche beenden
          </button>
        </div>
      )}
      {tab === 'Tagebuch' && (
        <div className="journal-book">
          <aside className="journal-leaf journal-index">
            <div className="journal-binding-mark" aria-hidden="true">
              <Bookmark size={16} />
            </div>
            <BookOpen size={30} strokeWidth={1.3} className="journal-book-emblem" aria-hidden="true" />
            <h2>{trip.name}</h2>
            {(trip.start_date || trip.end_date) && (
              <p className="journal-period">
                {[trip.start_date, trip.end_date]
                  .filter(Boolean)
                  .map((day) => dateLabel(day!))
                  .join(' – ')}
              </p>
            )}
            <div className="journal-index-heading">
              <h3>Tagesseiten</h3>
              <span>{dates.length}</span>
            </div>
            <div className="journal-index-content">
              {dates.length ? (
                <nav aria-label="Tagesseiten" ref={dayIndex}>
                  {dates.map((date, i) => (
                    <button
                      key={date}
                      aria-current={date === activeDay ? 'page' : undefined}
                      onClick={() => readDay(date)}
                    >
                      <span className="journal-index-date">
                        {germanDate(date, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                          year: date.slice(0, 4) === activeDay.slice(0, 4) ? undefined : 'numeric',
                        })}
                      </span>
                      <i aria-hidden="true" />
                      <span>{i + 1}</span>
                      <span className="journal-index-preview">
                        {days.get(date)?.map(entry => entry.title ||
                          entry.stop_ids.map(id => placeNames.get(id)).filter(Boolean).join(', ') ||
                          entry.text.trim().slice(0, 100) || entry.media[0]?.filename).join(' · ')}
                      </span>
                    </button>
                  ))}
                </nav>
              ) : (
                <p className="journal-index-empty">
                  {searching ? 'Keine passenden Tagesseiten.' : 'Dein erster Eintrag eröffnet die erste Tagesseite.'}
                </p>
              )}
            </div>
          </aside>
          <section className="journal-leaf journal-reading" aria-label="Tagebuchseite" ref={reading} tabIndex={-1}>
            {activeDay ? (
              <>
                <nav className="journal-day-picker" aria-label="Tagesseiten">
                  <button
                    className="btn-icon"
                    disabled={index < 1}
                    aria-label="Vorherige Tagesseite"
                    onClick={() => readDay(dates[index - 1])}
                  >
                    <ChevronLeft size={20} />
                  </button>
                  <label>
                    <span>{germanDate(activeDay, { weekday: 'long' })} · Seite {index + 1} von {dates.length}</span>
                    <select
                      ref={dayPicker}
                      aria-label="Tagesseite auswählen"
                      value={activeDay}
                      onChange={event => readDay(event.target.value)}
                    >
                      {dates.map(day => (
                        <option key={day} value={day}>
                          {germanDate(day, { day: 'numeric', month: 'short', year: 'numeric' })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="btn-icon"
                    disabled={index >= dates.length - 1}
                    aria-label="Nächste Tagesseite"
                    onClick={() => readDay(dates[index + 1])}
                  >
                    <ChevronRight size={20} />
                  </button>
                </nav>
                <header className="journal-dateline">
                  <span>{germanDate(activeDay, { weekday: 'long' })}</span>
                  <h2>{germanDate(activeDay, { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
                </header>
                <div className="journal-notes">
                  {dayEntries.map((entry) => (
                    <JournalNote
                      key={entry.id}
                      entry={entry}
                      data={data}
                      edit={() => setEditor({ entry })}
                      remove={() => {
                        setDeleteError('')
                        setDeleteEntry(entry)
                      }}
                      open={(stop) => setDetailId(stop.id)}
                    />
                  ))}
                </div>
                <button className="journal-add-note" onClick={() => setEditor({ initialDate: activeDay })}>
                  <Plus size={15} /> Eintrag für diesen Tag
                </button>
                <footer className="journal-folio">
                  <button
                    disabled={index < 1}
                    aria-label="Vorheriger Tag"
                    onClick={() => readDay(dates[index - 1], true)}
                  >
                    <ChevronLeft size={19} />
                  </button>
                  <span>
                    Seite {index + 1} von {dates.length}
                  </span>
                  <button
                    disabled={index >= dates.length - 1}
                    aria-label="Nächster Tag"
                    onClick={() => readDay(dates[index + 1], true)}
                  >
                    <ChevronRight size={19} />
                  </button>
                </footer>
              </>
            ) : searching ? (
              <div className="journal-blank">
                <Search size={30} strokeWidth={1.5} />
                <h2>Kein Eintrag gefunden</h2>
                <p>Versuche es mit einem anderen Ortsnamen, einem Stichwort oder einem Monat.</p>
              </div>
            ) : (
              <div className="journal-blank">
                <NotebookPen size={34} strokeWidth={1.3} />
                <h2>Die erste Seite</h2>
                <p>
                  Halte fest, wo du warst und was du mitnehmen möchtest. Fotos und Videos haben hier auch
                  Platz.
                </p>
                <button className="journal-add-note" onClick={() => setEditor({})}>
                  <Plus size={15} /> Ersten Eintrag schreiben
                </button>
              </div>
            )}
          </section>
        </div>
      )}
      {tab === 'Reisekarte' && <JournalMap data={data} open={(stop) => setDetailId(stop.id)} />}
      {tab === 'Lieblingsplätze' && (
        <FavoritePlaces data={data} open={(stop) => setDetailId(stop.id)} reload={reload} notify={notify} />
      )}
      {detail && (
        <JournalPlaceDetail
          data={data}
          stop={detail}
          reload={reload}
          onClose={() => setDetailId(null)}
          readDay={day => { setQuery(''); readDay(day) }}
          write={() => {
            setDetailId(null)
            setEditor({ initialStop: detail })
          }}
        />
      )}
      {editor && (
        <JournalEditor
          data={data}
          reload={reload}
          {...editor}
          onClose={() => setEditor(null)}
          onSave={(day) => {
            setEditor(null)
            setQuery('')
            readDay(day)
            notify('Tagebucheintrag gespeichert')
          }}
        />
      )}
      {deleteEntry && (
        <Modal
          title="Eintrag löschen?"
          busy={deleting}
          onClose={() => setDeleteEntry(null)}
        >
          <p>
            Der Eintrag vom {dateLabel(deleteEntry.date)} wird mit allen zugehörigen Fotos und Videos
            gelöscht.
          </p>
          {deleteError && (
            <p className="error" role="alert">
              {deleteError}
            </p>
          )}
          <div className="actions">
            <button disabled={deleting} className="btn btn-secondary" onClick={() => setDeleteEntry(null)}>
              Abbrechen
            </button>
            <button disabled={deleting} className="btn btn-danger" onClick={() => void confirmDelete()}>
              Eintrag löschen
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
