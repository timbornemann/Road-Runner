import { useLayoutEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import type { JournalEntry } from './journal-types'
import type { NotebookData } from './NotebookTypes'

export interface Trip {
  id: number
  name: string
  region: string
  description: string
  start_date: string | null
  end_date: string | null
  budget: number
  currency: string
  is_demo: boolean
}
interface Item {
  id: number
  trip_id: number
  tags: string[]
}
export interface Stop extends Item {
  place_id: number
  title: string
  kind: 'stop' | 'sleep' | 'sight'
  date: string | null
  time: string | null
  end_date: string | null
  address: string
  lat: number | null
  lon: number | null
  notes: string
  position: number
  saved: boolean
  done: boolean
  stage_id: number | null
  variant_id: number | null
}
export interface RouteVariant {
  id: number
  stage_id: number
  name: string
  notes: string
}
export interface RouteStage {
  id: number
  trip_id: number
  name: string
  notes: string
  position: number
  active_variant_id: number | null
  variants: RouteVariant[]
}
export interface Expense extends Item {
  title: string
  amount: number
  currency: string
  exchange_rate: number
  base_amount: number
  date: string
  category: string
  status: 'planned' | 'paid'
  notes: string
  source_type: 'shopping' | 'purchases' | 'mobility' | null
  source_id: number | null
  items: { id: number; name: string; quantity: number; unit: string }[]
}
export interface Purchase extends Item {
  title: string
  links?: { label: string; url: string }[]
  quantity: number
  unit: string
  estimated_cost: number
  currency: string
  exchange_rate: number
  paid: boolean
  notes: string
  done: boolean
  expense_id: number | null
  date: string | null
}
export interface Mobility extends Item {
  title: string
  kind: 'fuel' | 'ferry' | 'train' | 'parking' | 'toll' | 'other'
  date: string | null
  stop_id: number | null
  quantity: number | null
  odometer: number | null
  origin: string
  destination: string
  departure: string | null
  arrival: string | null
  estimated_cost: number
  currency: string
  exchange_rate: number
  paid: boolean
  notes: string
  done: boolean
  expense_id: number | null
}
export interface PantryItem extends Item {
  name: string
  quantity: number
  unit: string
}
export interface ShoppingItem extends PantryItem {
  done: boolean
  manual: boolean
  expense_id: number | null
}
export interface TripData {
  places: Place[]
  visits: Visit[]
  notebook: NotebookData
  trip: Trip
  stops: Stop[]
  stages: RouteStage[]
  journal_entries: JournalEntry[]
  favorite_stop_ids: number[]
  purchases: Purchase[]
  shopping: ShoppingItem[]
  mobility: Mobility[]
  expenses: Expense[]
  pantry: PantryItem[]
}

export interface Place extends Item {
  title: string
  category: string
  address: string
  lat: number | null
  lon: number | null
  description: string
  links: { label: string; url: string }[]
  icon_type: 'emoji' | 'lucide'
  icon: string
  osm_type: 'node' | 'way' | 'relation' | null
  osm_id: number | null
  image: { filename: string; mime_type: string; size: number; url: string } | null
}

export type Visit = Pick<Stop, 'id' | 'trip_id' | 'place_id' | 'kind' | 'date' | 'time' | 'end_date' | 'done' | 'position' | 'stage_id' | 'variant_id'>

export function activeRoute({ stages, stops }: TripData): Stop[] {
  const byId = new Map<number | null, RouteStage>(stages.map((stage) => [stage.id, stage]))
  const position = (stop: Stop) => byId.get(stop.stage_id)?.position ?? Number.MAX_SAFE_INTEGER
  return stops
    .filter((stop) =>
      !stop.saved && (stop.variant_id === null || stop.variant_id === byId.get(stop.stage_id)?.active_variant_id),
    )
    .sort((a, b) => position(a) - position(b) || a.position - b.position || a.id - b.id)
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body instanceof Blob ? body : JSON.stringify(body),
    cache: 'no-store',
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    const detail = payload?.detail
    throw new Error(
      typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail.map((entry: { msg: string }) => entry.msg).join(' · ')
          : 'Die Anfrage konnte nicht abgeschlossen werden (' + response.status + ').',
    )
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
export function money(value: number, currency = 'EUR') {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency }).format(value)
}
export function localDate(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export function dateLabel(date: string) {
  return new Date(date.slice(0, 10) + 'T12:00:00').toLocaleDateString('de-DE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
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
export function navUrl(stop: Pick<Stop, 'title' | 'address' | 'lat' | 'lon'>) {
  const target =
    stop.lat != null && stop.lon != null ? [stop.lat, stop.lon].join(',') : stop.address || stop.title
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(target)
}
export function Modal({
  title,
  onClose,
  children,
  busy = false,
  className = 'modal',
  wide = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  busy?: boolean
  className?: string
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedBackdrop = useRef(false)
  const titleId = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const opener = document.activeElement
    const workspace = opener?.closest('.module-workspace')
    dialog.showModal()
    if (window.matchMedia('(pointer: fine)').matches) {
      const fields = dialog.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"],[type="file"],[type="checkbox"]),select,textarea',
      )
      Array.from(fields).find(el => !el.matches(':disabled') && el.getClientRects().length)
        ?.focus({ preventScroll: true })
    }
    return () => {
      dialog.close()
      // Paying or deleting an entry can remove the original trigger.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return
        const next = opener instanceof HTMLElement && opener.isConnected && opener !== document.body
          ? opener
          : workspace?.querySelector<HTMLElement>('.rr-m-header button')
        next?.focus({ preventScroll: true })
      })
    }
  }, [])

  const lastError = useRef('')
  useLayoutEffect(() => {
    const error = ref.current?.querySelector<HTMLElement>('[role="alert"]')
    if (error?.textContent && lastError.current !== error.textContent) {
      error.scrollIntoView({ block: 'nearest' })
    }
    lastError.current = error?.textContent ?? ''
  })

  return createPortal(
    <dialog
      className="modal-backdrop"
      ref={ref}
      aria-labelledby={titleId}
      aria-busy={busy}
      onCancel={e => { e.preventDefault(); if (!busy) onClose() }}
      onPointerDown={e => { pressedBackdrop.current = e.target === e.currentTarget }}
      onClick={e => {
        // A stray tap beside a form must never discard the draft.
        if (!busy && pressedBackdrop.current && e.target === e.currentTarget && !e.currentTarget.querySelector('form')) onClose()
        pressedBackdrop.current = false
      }}
      onInvalidCapture={event => {
        let details = (event.target as Element).closest('details')
        while (details) {
          details.open = true
          details = details.parentElement?.closest('details') ?? null
        }
      }}
      onKeyDown={event => {
        if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing) return
        const target = event.target as HTMLElement
        if (target.matches('input[type="search"]')) event.preventDefault()
        if (!busy && (event.ctrlKey || event.metaKey) && target.matches('input:not([type="search"]), textarea')) {
          const form = target.closest('form')
          const submit = form?.querySelector<HTMLButtonElement>('.actions button:is(.btn-primary,.primary):not([type="button"])')
          if (form && submit && !submit.disabled) {
            event.preventDefault()
            form.requestSubmit(submit)
          }
        }
      }}
    >
      <div className={'modal-panel ' + className + (wide ? ' modal-wide' : '')}>
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="btn-icon" aria-label="Schließen" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  )
}
