import { useId, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Pencil, Trash2, type LucideIcon } from 'lucide-react'
import Markdown from '../Markdown'
import { NotebookBacklinks, useNotebookNavigation } from '../NotebookNavigation'
import { TagChips } from '../Tags'
import { IconButton } from './ui'
import type { Expense, Ride } from './context'
import './ledger.css'

export function LedgerSummary({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <aside className="rr-m-summary ledger-side">
      <button type="button" className="ledger-short-summary" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        {label} <strong>{value}</strong> <ChevronDown size={16} aria-hidden />
      </button>
      {children}
    </aside>
  )
}

export function LedgerFilter({
  label, value, options, onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  onChange: (value: string) => void
}) {
  return (
    <label className="ledger-filter">
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
        <option value="">{label}</option>
        {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
      <ChevronDown size={16} aria-hidden />
    </label>
  )
}

interface RowProps {
  item: Expense | Ride
  kind: 'mobility' | 'expense'
  icon: LucideIcon
  subtitle: string
  amount?: string
  status: string
  paid: boolean
  action?: { label: string; caption: string; onClick: () => void }
  onEdit: () => void
  onRemove: () => void
  children?: ReactNode
}

export function LedgerRow({ item, kind, icon: Icon, subtitle, amount, status, paid, action,
  onEdit, onRemove, children }: RowProps) {
  const { target } = useNotebookNavigation()
  const [expanded, setExpanded] = useState(target?.kind === kind && target.id === item.id)
  const id = useId()
  return (
    <article className="rr-m-row ledger-entry">
      <div className="ledger-line">
        <button className="ledger-summary" type="button" aria-expanded={expanded}
          aria-controls={id} onClick={() => setExpanded(!expanded)}>
          <span className="rr-m-row-icon"><Icon size={18} aria-hidden /></span>
          <span className="ledger-label">
            <strong>{item.title}</strong>
            <small>{subtitle}</small>
          </span>
          <span className="ledger-amount">
            <strong>{amount}</strong>
            <small className={paid ? 'settled' : 'pending'}>{status}</small>
          </span>
          <ChevronDown size={16} aria-hidden />
        </button>
        {action && (
          <button type="button" className="ledger-check" aria-label={item.title + ' ' + action.label}
            title={action.caption} onClick={action.onClick}>
            <Check size={17} aria-hidden /><span>{action.caption}</span>
          </button>
        )}
        <IconButton icon={Pencil} label={item.title + ' bearbeiten'} onClick={onEdit} />
      </div>
      <div hidden={!expanded} className="ledger-details" id={id}>
        {expanded && <>
          <div className="ledger-extra">
            <div>
              {children}
              <TagChips tags={item.tags} />
            </div>
            <IconButton icon={Trash2} label={item.title + ' löschen'} danger onClick={onRemove} />
          </div>
          {item.notes && <Markdown text={item.notes} className="rr-m-record-notes" />}
          <NotebookBacklinks target={{ kind, id: item.id }} />
        </>}
      </div>
    </article>
  )
}

export function LedgerLink({ kind, id, children }: {
  kind: 'expense' | 'mobility' | 'purchase' | 'stop'
  id: number
  children: ReactNode
}) {
  const { open } = useNotebookNavigation()
  return <button type="button" className="ledger-link" onClick={() => open({ kind, id })}>{children}</button>
}
