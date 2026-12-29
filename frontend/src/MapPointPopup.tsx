import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import * as L from 'leaflet'
import { X } from 'lucide-react'
import { useCompactLayout } from './viewport'
import './map-popup.css'

interface Props {
  map: L.Map
  coords: [number, number]
  onClose: () => void
  label: string
  children: ReactNode
}

export default function MapPointPopup({ map, coords: [lat, lon], onClose, label, children }: Props) {
  const [mount] = useState(() => document.createElement('div'))
  const compact = useCompactLayout()
  const dialog = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (compact) {
      const sheet = dialog.current
      if (!sheet) return
      sheet.focus({ preventScroll: true })
      let frame = 0
      function keepPinVisible() {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          const bounds = map.getContainer().getBoundingClientRect()
          const card = sheet!.getBoundingClientRect()
          if (!bounds.height || !card.height) return
          const side = window.matchMedia('(orientation: landscape)').matches
          map.panInside([lat, lon], {
            animate: false,
            paddingTopLeft: L.point(22, Math.min(77, bounds.height / 2)),
            paddingBottomRight: side
              ? L.point(bounds.right - card.left + 20, 32)
              : L.point(22, bounds.bottom - card.top + 20),
          })
        })
      }
      const observer = new ResizeObserver(keepPinVisible)
      observer.observe(sheet)
      map.on('resize', keepPinVisible)
      return () => {
        cancelAnimationFrame(frame)
        observer.disconnect()
        map.off('resize', keepPinVisible)
      }
    }
    const popup = L.popup({
      className: 'pl-point-popup', offset: [0, -29], closeButton: false,
      closeOnClick: false, closeOnEscapeKey: false, maxWidth: 350, minWidth: 0,
      autoPanPaddingBottomRight: [12, 20],
    }).setLatLng([lat, lon]).setContent(mount)
    function size() {
      const { x, y } = map.getSize()
      const topPadding = x < 376 ? 106 : 58
      popup.options.autoPanPaddingTopLeft = L.point(12, topPadding)
      mount.style.width = Math.min(340, Math.max(100, x - 36)) + 'px'
      mount.style.setProperty('--pl-popup-height', Math.min(445, Math.max(72, y - topPadding - 74)) + 'px')
    }
    function resize() {
      size()
      popup.update()
    }
    size()
    popup.openOn(map)
    map.on('resize', resize)
    // Images and expanded sections can grow after Leaflet's initial placement.
    const observer = new ResizeObserver(() => {
      if (popup.isOpen()) popup.setLatLng([lat, lon])
    })
    observer.observe(mount)
    mount.querySelector<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true })
    return () => {
      observer.disconnect()
      map.off('resize', resize)
      popup.remove()
    }
  }, [map, mount, lat, lon, compact])

  useEffect(() => {
    const container = compact ? dialog.current : map.getContainer()
    if (!container) return
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        onClose()
      }
    }
    container.addEventListener('keydown', keydown)
    return () => container.removeEventListener('keydown', keydown)
  }, [map, onClose, compact])

  const content = (
    <div ref={dialog} className={'pl-popup-body' + (compact ? ' pl-popup-sheet' : '')}
      role="dialog" aria-label={label} tabIndex={-1}
      onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
      <button type="button" className="pl-popup-close" onClick={onClose} aria-label="Karten-Popup schließen">
        <X size={18} />
      </button>
      <div className="pl-popup-scroll">{children}</div>
    </div>
  )
  return compact ? content : createPortal(content, mount)
}
