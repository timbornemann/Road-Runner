import { useId, useState } from 'react'
import { Check, ChevronDown, Pencil, Trash2 } from 'lucide-react'
import Markdown from '../Markdown'
import { NotebookBacklinks, useNotebookNavigation } from '../NotebookNavigation'
import { TagChips, tagKey } from '../Tags'
import type { Expense, Purchase } from './context'
import { IconButton, moneyLabel, qty, todayLabel } from './ui'

interface Props {
  item: Purchase
  expense?: Expense
  currency: string
  groupTag?: string
  onComplete: () => void
  onEdit: () => void
  onRemove: () => void
}

export default function PurchaseRow({ item, expense, currency, groupTag, onComplete, onEdit, onRemove }: Props) {
  const { target } = useNotebookNavigation()
  const [expanded, setExpanded] = useState(target?.kind === 'purchase' && target.id === item.id)
  const detailsId = useId()
  const otherTags = groupTag ? item.tags.filter(tag => tagKey(tag) !== tagKey(groupTag)) : item.tags
  const quantity = qty(item.quantity) + ' ' + (item.unit || 'Stk.')
  const action = item.done ? 'Status bearbeiten' : 'als gekauft abhaken'

  return (
    <article className={'purchase-row' + (item.done ? ' is-done' : '')}>
      <div className="purchase-line">
        <button type="button" className="purchase-check" onClick={item.done ? onEdit : onComplete}
          aria-label={item.title + ' ' + action} title={item.done ? 'Erledigt · Status bearbeiten' : 'Als gekauft abhaken'}>
          <span>{item.done && <Check size={15} strokeWidth={3} />}</span>
        </button>
        <button type="button" className="purchase-summary" aria-controls={detailsId}
          aria-label={'Details zu ' + item.title} aria-describedby={detailsId + '-quantity ' + detailsId + '-price'}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span className="purchase-name">
            <strong>{item.title}</strong>
            <span className="purchase-quantity" id={detailsId + '-quantity'}>{quantity}</span>
          </span>
          {otherTags.length > 0 && (
            <span className="purchase-tag">
              <span>{otherTags[0]}</span>
              {otherTags.length > 1 && <small>+{otherTags.length - 1}</small>}
            </span>
          )}
          <span className="purchase-price" id={detailsId + '-price'}>
            {expense ? moneyLabel(expense.base_amount, currency) : <span aria-label="Preis offen">–</span>}
            {expense && item.done !== item.paid && <small>{item.paid ? 'Bezahlt' : 'Noch geplant'}</small>}
          </span>
          <ChevronDown className="purchase-expand" size={17} />
        </button>
        <IconButton icon={Pencil} label={item.title + ' bearbeiten'} onClick={onEdit} />
      </div>
      <div className="purchase-details" id={detailsId} hidden={!expanded}>
        {expanded && (
          <>
            <div className="purchase-detail-head">
              <div>
                <span>{item.done ? 'Erledigt' : 'Offen'} · {quantity}</span>
                {expense ? (
                  <span>
                    {expense.status === 'paid' ? 'Bezahlt' : 'Zahlung geplant'}
                    {expense.currency !== currency && ' · ' + moneyLabel(expense.amount, expense.currency)}
                    {expense.status === 'paid' && expense.date && ' · ' + todayLabel(expense.date)}
                  </span>
                ) : <span>Kein Preis hinterlegt</span>}
              </div>
              <IconButton icon={Trash2} label={item.title + ' löschen'} danger onClick={onRemove} />
            </div>
            <TagChips tags={item.tags} />
            {item.notes && <Markdown text={item.notes} className="rr-m-record-notes" />}
            <NotebookBacklinks target={{ kind: 'purchase', id: item.id }} />
          </>
        )}
      </div>
    </article>
  )
}
