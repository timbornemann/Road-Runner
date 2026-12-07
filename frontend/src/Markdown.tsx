import { lazy, Suspense } from 'react'

export interface MarkdownProps {
  text: string
  className?: string
  onTaskChange?: (text: string) => void
  busy?: boolean
}

const MarkdownDocument = lazy(() => import('./MarkdownDocument'))

export default function Markdown(props: MarkdownProps) {
  if (!props.text.trim()) return null
  return (
    <Suspense fallback={
      <div className={'rr-markdown ' + (props.className ?? '')}
        style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{props.text}</div>
    }>
      <MarkdownDocument {...props} />
    </Suspense>
  )
}
