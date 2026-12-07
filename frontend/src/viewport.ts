import { useEffect, useSyncExternalStore } from 'react'

// Keep in sync with the compact navigation breakpoint in styles.css.
const compactViewport = window.matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 1000px)')

function subscribe(notify: () => void) {
  compactViewport.addEventListener('change', notify)
  return () => compactViewport.removeEventListener('change', notify)
}

export function useCompactLayout() {
  return useSyncExternalStore(subscribe, () => compactViewport.matches)
}

// Some mobile keyboards shrink only the visual viewport, leaving fixed dialogs behind them.
export function useVisualViewport() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const style = document.documentElement.style
    const update = () => {
      if (viewport.scale !== 1) return
      style.setProperty('--visual-viewport-height', viewport.height + 'px')
      style.setProperty('--visual-viewport-top', viewport.offsetTop + 'px')
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      style.removeProperty('--visual-viewport-height')
      style.removeProperty('--visual-viewport-top')
    }
  }, [])
}
