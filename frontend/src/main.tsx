import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpFromLine,
  BookOpen,
  Cable,
  CalendarDays,
  CarFront,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  Compass,
  LayoutDashboard,
  MapPinned,
  Menu,
  MountainSnow,
  NotebookTabs,
  Package,
  Plus,
  Route as RouteIcon,
  ShoppingBasket,
  WalletCards,
  X,
} from 'lucide-react'
import '@fontsource-variable/dm-sans/wght.css'
import './styles.css'
import { AgentConnection, useAgentConnection } from './AgentConnection'
import { hashDestination, NotebookNavigation, targetIndex, targetPages } from './NotebookNavigation'
import './notebook-links.css'
import type { NotebookSource, NotebookTarget } from './NotebookTypes'
import Overview, { type Page } from './Overview'
import { BudgetEditor, TripChooser, TripEditor, tripStatus } from './Trips'
import { TripExport, TripImport, exportNotice } from './TripTransfer'
import { api, type Stop, type Trip, type TripData } from './shared'
import { useCompactLayout, useVisualViewport } from './viewport'

const Notebook = lazy(() => import('./Notebook'))
const Journal = lazy(() => import('./Journal'))
const RouteView = lazy(() => import('./Route'))
const Places = lazy(() => import('./Places'))
const Modules = lazy(() => import('./Modules'))
const items = [
  { id: 'overview', label: 'Übersicht', icon: LayoutDashboard },
  { id: 'notebook', label: 'Planungsheft', icon: NotebookTabs },
  { id: 'route', label: 'Routenplanung', icon: RouteIcon },
  { id: 'places', label: 'Ortekarte', icon: MapPinned },
  { id: 'journal', label: 'Reisetagebuch', icon: BookOpen },
  { id: 'purchases', label: 'Anschaffungen', icon: Package },
  { id: 'pantry', label: 'Vorräte & Einkauf', icon: ShoppingBasket },
  { id: 'mobility', label: 'Auto & Verkehr', icon: CarFront },
  { id: 'finance', label: 'Finanzen', icon: WalletCards },
] as const
const mobileItems = [
  { id: 'overview', label: 'Übersicht', icon: LayoutDashboard },
  { id: 'route', label: 'Route', icon: RouteIcon },
  { id: 'places', label: 'Orte', icon: MapPinned },
  { id: 'notebook', label: 'Heft', icon: NotebookTabs },
] as const
function hashPage(): Page {
  const destination = hashDestination()
  if (destination) return destination.page
  const id = location.hash.slice(1).split('/')[0]
  return items.find((item) => item.id === id)?.id ?? 'overview'
}
function preferredTrip(trips: Trip[]) {
  return [...trips].sort((a, b) => {
    const rank = (trip: Trip) => ({ Unterwegs: 0, 'In Planung': 1, Abgeschlossen: 2 })[tripStatus(trip)] ?? 3
    return (
      Number(a.is_demo) - Number(b.is_demo) ||
      rank(a) - rank(b) ||
      (rank(a) === 2
        ? (b.end_date || '').localeCompare(a.end_date || '')
        : (a.start_date || '9999').localeCompare(b.start_date || '9999'))
    )
  })[0]
}
function App() {
  const compact = useCompactLayout()
  useVisualViewport()
  const [page, setPage] = useState<Page>(hashPage)
  const [routeMap, setRouteMap] = useState(() => location.hash === '#route/map')
  const [target, setTarget] = useState<NotebookTarget | null>(() => hashDestination()?.target ?? null)
  const [trips, setTrips] = useState<Trip[]>([])
  const [data, setData] = useState<TripData | null>(null)
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [dialog, setDialog] = useState<'select' | 'edit' | 'new' | 'import' | 'agent' | 'budget' | null>(null)
  const [editTrip, setEditTrip] = useState<Trip>()
  const [drawer, setDrawer] = useState(false)
  const [toast, setToast] = useState('')
  const [quickAction, setQuickAction] = useState('')
  const [linkSource, setLinkSource] = useState<{ tripId: number; source: NotebookSource } | null>(null)
  const [journalStop, setJournalStop] = useState<Stop>()
  const selected = useRef<number | undefined>(undefined)
  const requestedTrip = useRef<number | undefined>(hashDestination()?.tripId)
  const version = useRef(0)
  const menu = useRef<HTMLDialogElement>(null)
  const mainContent = useRef<HTMLElement>(null)
  const notify = useCallback((message: string) => setToast(message), [])
  const load = useCallback(async (requested?: number) => {
    if (requested !== undefined) requestedTrip.current = requested
    const seq = ++version.current
    try {
      const list = await api<Trip[]>('/api/trips')
      const lastTrip = list.find((t) => t.id === Number(localStorage.getItem('rr.trip')))
      const preferred = preferredTrip(list)
      const initial =
        lastTrip &&
        preferred &&
        lastTrip.is_demo === preferred.is_demo &&
        tripStatus(lastTrip) === tripStatus(preferred)
          ? lastTrip
          : preferred
      const trip = list.find((t) => t.id === (requestedTrip.current ?? selected.current)) ?? initial
      const contents = trip ? await api<TripData>('/api/trips/' + trip.id) : null
      if (seq !== version.current) return
      selected.current = trip?.id
      requestedTrip.current = undefined
      if (trip) localStorage.setItem('rr.trip', String(trip.id))
      else localStorage.removeItem('rr.trip')
      setTrips(list)
      setData(contents)
      setReady(true)
      setLoadError('')
    } catch (e) {
      if (seq === version.current) {
        setLoadError((e as Error).message)
        setReady(true)
      }
      throw e
    }
  }, [])
  const reload = useCallback(() => load(), [load])
  const connection = useAgentConnection(reload)
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void load().catch(() => {})
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    const hash = () => {
      const nextPage = hashPage()
      const destination = hashDestination()
      setRouteMap(location.hash === '#route/map')
      if (destination?.tripId && destination.tripId !== selected.current) void load(destination.tripId).catch(() => {})
      setTarget(destination?.target ?? null)
      setPage(nextPage)
      if (nextPage !== 'places') setLinkSource(null)
      if (nextPage !== 'journal') setJournalStop(undefined)
      setDrawer(false)
      if (!destination) window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', hash)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('hashchange', hash)
    }
  }, [load])
  useEffect(() => {
    document.title = (items.find((i) => i.id === page)?.label || 'Reiseübersicht') + ' · Road-Runner'
  }, [page])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 4200)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    if (!compact) {
      setDrawer(false)
      return
    }
    const element = menu.current
    if (!drawer || !element) return
    element.showModal()
    return () => element.close()
  }, [drawer, compact])
  function go(to: Page, record: NotebookTarget | null = null) {
    if (to !== 'places') setLinkSource(null)
    if (to !== 'journal') setJournalStop(undefined)
    location.hash = record && data ? [to, record.kind, record.id, data.trip.id].join('/') : to
    setTarget(record)
    setPage(to)
    setDrawer(false)
    window.scrollTo(0, 0)
  }
  function openRecord(record: NotebookTarget | null) {
    setQuickAction('')
    setJournalStop(undefined)
    go(record ? targetPages[record.kind] : 'notebook', record)
  }
  function navigate(to: Page) {
    setQuickAction('')
    go(to)
    if (compact) requestAnimationFrame(() => mainContent.current?.focus({ preventScroll: true }))
  }
  function edit(trip: Trip) {
    setEditTrip(trip)
    setDialog('edit')
  }
  function newTrip() {
    setDrawer(false)
    setDialog('new')
  }
  function importTrip() {
    setDrawer(false)
    setDialog('import')
  }
  async function choose(id: number) {
    await load(id)
    setDialog(null)
    go('overview')
  }
  const current = items.find((i) => i.id === page)!
  const mapWorkspace = !!data && (page === 'places' || page === 'route')
  const index = useMemo(() => targetIndex(data), [data])
  const nativeKey = [data?.trip.id, page, target?.kind, target?.id].join('/')
  const navigation = (
    <>
      <div className="sidebar-heading">
        <a
          className="brand"
          href="#overview"
          aria-label="Road-Runner Übersicht"
          onClick={() => navigate('overview')}
        >
          <span className="brand-symbol">
            <MountainSnow size={25} strokeWidth={2.1} />
          </span>
          <span>
            Road<span className="brand-hyphen">-</span>Runner
          </span>
        </a>
        {compact && (
          <button className="btn-icon menu-close" aria-label="Menü schließen" onClick={() => setDrawer(false)}>
            <X size={21} />
          </button>
        )}
      </div>
      <button
        className="trip-switch"
        onClick={() => {
          setDialog('select')
          setDrawer(false)
        }}
      >
        <span className="switch-icon">
          <MapPinned size={19} />
        </span>
        <span className="switch-content">
          <small>Meine Reise</small>
          <strong>{data?.trip.name ?? 'Reise wählen'}</strong>
        </span>
        <ChevronsUpDown size={15} />
      </button>
      <span className="nav-heading">Reiseplaner</span>
      <nav aria-label="Reisebereiche">
        {items.map(({ id, label, icon: Icon }) => (
          <a
            key={id}
            href={'#' + id}
            className={'nav-entry' + (page === id ? ' active' : '')}
            aria-current={page === id ? 'page' : undefined}
            onClick={() => navigate(id)}
          >
            <Icon size={19} />
            <span>{label}</span>
          </a>
        ))}
      </nav>
      <div className="side-footer">
        <button
          className="side-export"
          onClick={() => {
            setDrawer(false)
            setDialog('agent')
          }}
        >
          <Cable size={17} />
          KI-Agent verbinden
        </button>
        {data && (
          <>
            <TripExport trip={data.trip} onDownload={() => {
              setDrawer(false)
              notify(exportNotice)
            }} />
            <button className="side-export" onClick={importTrip}>
              <ArrowUpFromLine size={17} />
              Reise importieren
            </button>
          </>
        )}
        <div className="server-status">
          <span className={'connection-dot' + (loadError ? ' disconnected' : '')} />
          {loadError ? 'Verbindung unterbrochen' : ready ? 'Lokal verbunden' : 'Verbinde …'}
        </div>
      </div>
    </>
  )
  const shell = (
    <div className="app-frame">
      <a className="skip-content" href="#main-content" onClick={e => {
        e.preventDefault()
        mainContent.current?.focus()
      }}>
        Zum Inhalt
      </a>
      {compact ? (
        <dialog ref={menu} className="sidebar mobile-menu" aria-label="Reisemenü" id="trip-navigation"
          onCancel={e => { e.preventDefault(); setDrawer(false) }}
          onClick={e => {
            if (e.target !== e.currentTarget) return
            const rect = e.currentTarget.getBoundingClientRect()
            if (e.clientX < rect.left || e.clientX >= rect.right) setDrawer(false)
          }}>
          {navigation}
        </dialog>
      ) : <aside className="sidebar" aria-label="Reise-Navigation">{navigation}</aside>}
      <div className={'workspace' + (mapWorkspace ? ' map-workspace' : '')}>
        <header className="topbar">
          {compact ? (
            <>
              <button className="mobile-trip-switch" onClick={() => setDialog('select')}
                aria-label={'Reise wechseln' + (data ? ': ' + data.trip.name : '')}>
                <span className="mobile-trip-symbol"><MountainSnow size={20} /></span>
                <span className="mobile-trip-name">{data?.trip.name ?? 'Meine Reisen'}</span>
                <ChevronsUpDown size={16} />
              </button>
              {mapWorkspace && <h1 className="mobile-page-title">{current.label}</h1>}
            </>
          ) : (
            <>
              <div className="breadcrumbs">
                <Compass size={17} />
                <button className="breadcrumb-trips" onClick={() => setDialog('select')}>
                  Meine Reisen
                </button>
                <ChevronRight size={13} />
                {mapWorkspace ? <h1>{current.label}</h1> : <strong>{current.label}</strong>}
              </div>
              <div className="bar-actions">
                <span className="today-date">
                  <CalendarDays size={15} />
                  {new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}
                </span>
                <button className="btn btn-secondary top-new" onClick={newTrip}>
                  <Plus size={15} />
                  Neue Reise
                </button>
              </div>
            </>
          )}
        </header>
        <main className="main-content" id="main-content" ref={mainContent} tabIndex={-1} aria-label={current.label}>
          {loadError && (
            <div className="network-error" role="alert">
              <CircleAlert size={18} />
              <span>Der Server konnte nicht geladen werden. {loadError}</span>
              <button className="text-link" onClick={() => void reload().catch(() => {})}>
                Erneut versuchen
              </button>
            </div>
          )}
          {!ready ? (
            <div className="panel empty-state">
              <Compass size={30} />
              <h1>Reise wird geladen …</h1>
            </div>
          ) : data ? (
            page === 'overview' ? (
              <Overview
                key={data.trip.id}
                compact={compact}
                data={data}
                go={go}
                edit={() => edit(data.trip)}
                editBudget={() => setDialog('budget')}
                openStop={(id) => openRecord({ kind: 'visit', id })}
                quick={(kind) => {
                  setQuickAction(kind)
                  go(kind === 'expense' ? 'finance' : kind === 'shopping' ? 'pantry' : 'mobility')
                }}
              />
            ) : page === 'notebook' ? (
              <Suspense fallback={<p role="status">Planungsheft wird geladen …</p>}>
                <Notebook key={data.trip.id} data={data} reload={reload} notify={notify} target={target} onOpen={openRecord} />
              </Suspense>
            ) : page === 'places' ? (
              <Suspense fallback={<p role="status">Ortekarte wird geladen …</p>}>
                <Places key={data.trip.id} data={data} reload={reload} notify={notify}
                  linkSource={linkSource?.tripId === data.trip.id ? linkSource.source : undefined}
                  initialPlaceId={target?.kind === 'stop' ? target.id : undefined}
                  onOpenVisit={id => openRecord({kind: 'visit', id})} />
              </Suspense>
            ) : page === 'route' ? (
              <Suspense fallback={<p role="status">Routenplanung wird geladen …</p>}>
                <RouteView
                  key={nativeKey + (routeMap ? '/map' : '')}
                  data={data}
                  initialMap={routeMap}
                  reload={reload}
                  notify={notify}
                  onJournal={(stop) => {
                    setJournalStop(stop)
                    go('journal')
                  }}
                />
              </Suspense>
            ) : page === 'journal' ? (
              <Suspense fallback={<p role="status">Reisetagebuch wird geladen …</p>}>
                <Journal
                  key={nativeKey}
                  data={data}
                  reload={reload}
                  notify={notify}
                  initialStop={journalStop?.trip_id === data.trip.id ? journalStop : undefined}
                />
              </Suspense>
            ) : (
              <Suspense fallback={<p role="status">Bereich wird geladen …</p>}>
                <Modules
                  key={nativeKey}
                  page={page}
                  data={data}
                  reload={reload}
                  notify={notify}
                  quickAction={quickAction}
                  onEditTrip={() => setDialog('budget')}
                  onQuickHandled={() => setQuickAction('')}
                />
              </Suspense>
            )
          ) : (
            !loadError && (
              <div className="panel empty-state">
                <MapPinned size={36} />
                <h1>Meine Reisen</h1>
                <p>Plane deine erste Reise oder importiere eine geteilte Reise aus einer JSON-Datei.</p>
                <div className="trip-start-actions">
                  <button className="btn btn-primary" onClick={newTrip}>
                    <Plus size={16} />
                    Neue Reise
                  </button>
                  <button className="btn btn-secondary" onClick={importTrip}>
                    <ArrowUpFromLine size={16} />
                    Reise importieren
                  </button>
                </div>
              </div>
            )
          )}
        </main>
      </div>
      {compact && (
        <nav className="mobile-nav" aria-label="Hauptnavigation">
          {mobileItems.map(({ id, label, icon: Icon }) => (
            <a key={id} href={'#' + id} aria-current={page === id ? 'page' : undefined}
              onClick={() => navigate(id)}>
              <Icon size={20} /><span>{label}</span>
            </a>
          ))}
          <button type="button" aria-label="Menü öffnen" aria-haspopup="dialog" aria-controls="trip-navigation"
            aria-expanded={drawer} className={mobileItems.some(item => item.id === page) ? '' : 'current-section'}
            onClick={e => {
              // Touch activation in WebKit does not focus buttons before a dialog opens.
              e.currentTarget.focus({ preventScroll: true })
              setDrawer(true)
            }}>
            <Menu size={20} /><span>Menü</span>
          </button>
        </nav>
      )}
      {dialog === 'select' && (
        <TripChooser
          trips={trips}
          selected={data?.trip.id}
          choose={(id) => void choose(id).catch((e) => notify(e.message))}
          close={() => setDialog(null)}
          create={newTrip}
          importTrip={importTrip}
          edit={edit}
        />
      )}
      {dialog === 'import' && (
        <TripImport trips={trips} close={() => setDialog(null)} imported={async id => {
          try {
            await choose(id)
            notify('Reise als neue Kopie importiert.')
          } catch {
            // The import succeeded. Only refresh the trip, never submit the file again.
            setDialog(null)
            go('overview')
            notify('Reise importiert. Bitte lade die Ansicht neu.')
          }
        }} />
      )}
      {dialog === 'agent' && <AgentConnection connection={connection} onClose={() => setDialog(null)} />}
      {dialog === 'budget' && data && (
        <BudgetEditor key={data.trip.id} data={data} close={() => setDialog(null)}
          saved={async () => {
            setDialog(null)
            try {
              await reload()
              notify('Budget gespeichert.')
            } catch {
              notify('Budget gespeichert. Bitte lade die Ansicht neu.')
            }
          }} />
      )}
      {(dialog === 'edit' || dialog === 'new') && (
        <TripEditor
          trip={dialog === 'edit' ? editTrip : undefined}
          close={() => setDialog(null)}
          saved={async (id) => {
            await choose(id)
            notify(dialog === 'edit' ? 'Reise gespeichert' : 'Reise angelegt')
          }}
          removed={async () => {
            await load()
            setDialog(null)
            go('overview')
            notify('Reise gelöscht')
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button aria-label="Meldung schließen" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  )
  return (
    <NotebookNavigation.Provider value={{ data, index, target, open: openRecord,
      createLinkedPlace: source => {
        if (!data) return
        setLinkSource({ tripId: data.trip.id, source })
        navigate('places')
      },
    }}>
      {shell}
    </NotebookNavigation.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
