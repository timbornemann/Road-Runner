import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { Map as LeafletMap } from 'leaflet'
import './map-editor.css'

// The editor only changes the layer on the existing map. Leaflet retains the viewport and tiles.
export function useMapEditor(editing: boolean, showMap: () => void, showForm: () => void) {
  const [map, setMap] = useState<LeafletMap | null>(null)
  return { map, setMap, editing, showMap, showForm }
}
export const MapEditorContext = createContext<ReturnType<typeof useMapEditor> | null>(null)
export function useEditorMap(map: LeafletMap | null) {
  const editor = useContext(MapEditorContext)
  const setMap = editor?.setMap
  useEffect(() => {
    setMap?.(map)
    return () => setMap?.(null)
  }, [setMap, map])
  return !!editor?.editing
}

export function EditorPanel({
  title,
  busy,
  onClose,
  children,
}: {
  title: string
  busy: boolean
  onClose: () => void
  children: ReactNode
}) {
  const panel = useRef<HTMLElement>(null)
  const lastError = useRef('')
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) {
      const inputs = panel.current?.querySelectorAll<HTMLElement>('input,select')
      Array.from(inputs ?? [])
        .find((field) => field.getClientRects().length)
        ?.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const error = panel.current?.querySelector<HTMLElement>('[role="alert"]')
    if (error?.textContent && lastError.current !== error.textContent) error.scrollIntoView({ block: 'nearest' })
    lastError.current = error?.textContent ?? ''
  })
  return (
    <section
      ref={panel}
      className="map-editor"
      aria-label={title}
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing || busy) return
        const field = event.target as HTMLElement
        if (event.key === 'Enter' && field.matches('input[type="search"]')) event.preventDefault()
        if (
          event.key === 'Enter' &&
          (event.ctrlKey || event.metaKey) &&
          field.matches('input:not([type="search"]), textarea')
        ) {
          event.preventDefault()
          field.closest('form')?.requestSubmit()
        }
      }}
    >
      <header>
        <button type="button" className="btn-icon" aria-label="Zurück" onClick={onClose} disabled={busy}>
          <ArrowLeft size={19} />
        </button>
        <h2>{title}</h2>
      </header>
      {children}
    </section>
  )
}
