import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Ellipsis, ExternalLink, type LucideIcon } from 'lucide-react'
import './quick-actions.css'

export type QuickAction = {
  label: string
  icon?: LucideIcon
  danger?: boolean
  disabled?: boolean
} & ({ onClick: () => void; href?: never } | { href: string; onClick?: () => void })

type Actions = readonly (QuickAction | false | null | undefined)[]
type Menu = {
  actions: QuickAction[]
  title?: string
  anchor: HTMLElement
  point?: { x: number; y: number }
  last?: boolean
}

function available(actions: Actions) {
  return actions.filter((action): action is QuickAction => !!action &&
    (action.href === undefined || /^https?:\/\//i.test(action.href)))
}

const controls = '[role="menuitem"]:not(:disabled)'
const labelFor = (title?: string) => title ? 'Aktionen für ' + title : 'Schnellaktionen'

function ActionMenu({ state, id, close }: { state: Menu; id: string; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const { anchor, actions, title, point, last } = state
  const restore = () => {
    close()
    anchor.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    const menu = ref.current!
    const rect = anchor.getBoundingClientRect()
    const viewport = window.visualViewport
    const left = (viewport?.offsetLeft ?? 0) + 8
    const top = (viewport?.offsetTop ?? 0) + 8
    const width = (viewport?.width ?? document.documentElement.clientWidth) - 16
    const height = (viewport?.height ?? document.documentElement.clientHeight) - 16
    menu.style.setProperty('--quick-width', width + 'px')
    menu.style.maxHeight = height + 'px'
    const x = point?.x ?? (rect.right - menu.offsetWidth)
    let y = point?.y ?? rect.bottom + 4
    if (y + menu.offsetHeight > top + height) y = (point?.y ?? rect.top - 4) - menu.offsetHeight
    menu.style.left = Math.max(left, Math.min(x, left + width - menu.offsetWidth)) + 'px'
    menu.style.top = Math.max(top, Math.min(y, top + height - menu.offsetHeight)) + 'px'
    const items = menu.querySelectorAll<HTMLElement>(controls)
    const first = items[last ? items.length - 1 : 0] ?? menu
    first.focus({ preventScroll: true })
    if (last) menu.scrollTop = menu.scrollHeight

    function outside(event: Event) {
      if (event.target instanceof Node && menu.contains(event.target)) return
      // The active button handles its own second tap.
      if (event.target instanceof Node && anchor.matches('.quick-actions-trigger') && anchor.contains(event.target)) return
      close()
    }
    const listeners = new AbortController()
    const options = { capture: true, signal: listeners.signal }
    document.addEventListener('pointerdown', outside, options)
    document.addEventListener('focusin', outside, options)
    document.addEventListener('scroll', outside, options)
    window.addEventListener('blur', close, { signal: listeners.signal })
    window.addEventListener('resize', close, options)
    viewport?.addEventListener('resize', close, options)
    return () => listeners.abort()
  }, [state, close])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation()
    if (event.key === 'Tab' || event.key === 'Escape') {
      if (event.key === 'Escape') event.preventDefault()
      restore()
      return
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(controls))
    if (!items.length) return
    const index = items.indexOf(document.activeElement as HTMLElement)
    let next: number
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === ' ' && items[index]?.matches('a')) {
      event.preventDefault()
      items[index].click()
      return
    } else return
    event.preventDefault()
    items[next].focus()
  }

  return createPortal(
    <div className="quick-actions-menu" ref={ref} id={id} role="menu" aria-label={labelFor(title)} tabIndex={-1}
      onKeyDown={navigate} onClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
      {title && <div className="quick-actions-title" title={title}>{title}</div>}
      {actions.map(({ label, icon: Icon, onClick, href, danger, disabled }, i) => {
        const props = {
          role: 'menuitem', tabIndex: -1, className: danger ? 'danger' : undefined,
          onClick: () => { restore(); onClick?.() },
        }
        const content = <>{Icon && <Icon size={17} aria-hidden />}<span>{label}</span></>
        return href && !disabled
          ? <a {...props} key={i} href={href} target="_blank" rel="noopener noreferrer">
              {content}<ExternalLink size={14} aria-hidden />
            </a>
          : <button {...props} key={i} type="button" disabled={disabled}>{content}</button>
      })}
    </div>,
    anchor.closest('dialog[open]') ?? document.body,
  )
}

function ActionButton({ id, state, show, title, actions }: {
  id: string
  state: Menu | null
  show: (menu: Menu | null) => void
  title?: string
  actions: QuickAction[]
}) {
  const triggerId = useId()
  const active = state?.anchor.id === triggerId
  return (
    <button className="quick-actions-trigger" id={triggerId} type="button" title={labelFor(title)} aria-label={labelFor(title)}
      aria-haspopup="menu" aria-expanded={active} aria-controls={active ? id : undefined}
      onClick={event => {
        event.stopPropagation()
        show(active ? null : { title, actions, anchor: event.currentTarget })
      }}
      onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp', 'ContextMenu'].includes(event.key) && !(event.shiftKey && event.key === 'F10')) return
        event.preventDefault()
        event.stopPropagation()
        show({ title, actions, anchor: event.currentTarget, last: event.key === 'ArrowUp' })
      }}>
      <Ellipsis size={19} aria-hidden />
    </button>
  )
}

export function useQuickActions() {
  const [state, setState] = useState<Menu | null>(null)
  const id = useId()
  const close = useCallback(() => setState(null), [])

  const open = useCallback((event: ReactMouseEvent | MouseEvent, actions: Actions, title?: string) => {
    const target = event.target
    if (!(target instanceof Element) || target.closest('a, input, select, textarea, [contenteditable]:not([contenteditable="false"])')
      || window.getSelection()?.toString()) return
    const items = available(actions)
    if (!items.length) return
    event.preventDefault()
    event.stopPropagation()
    const row = event.currentTarget instanceof HTMLElement ? event.currentTarget : target
    const anchor = target.closest<HTMLElement>('button, summary, [tabindex]')
      ?? row.querySelector<HTMLElement>('.quick-actions-trigger, button, summary') ?? document.body
    const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined
    setState({ title, actions: items, anchor, point })
  }, [])

  function button(actions: Actions, title?: string) {
    const items = available(actions)
    if (!items.length) return null
    return <ActionButton id={id} state={state} show={setState} title={title} actions={items} />
  }

  return { open, button, menu: state && <ActionMenu state={state} id={id} close={close} /> }
}
