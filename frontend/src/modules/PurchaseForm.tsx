import { useState } from 'react'
import { TagEditor, tripTags } from '../Tags'
import { Field, Modal, dayNow, qty } from './ui'
import { useTrip, type Purchase } from './context'
import { MoneyFields, paymentBody, paymentValue } from './money'
import { ProductLinkEditor } from './ProductLinks'

export interface PurchaseDraft {
  title: string
  count: string
  price: string
  tags: string[]
  links?: Purchase['links']
}

export function PurchaseForm({
  item,
  draft,
  onAdded,
  onClose,
}: {
  item?: Purchase
  draft?: PurchaseDraft
  onAdded?: (tags: string[], done: boolean) => void
  onClose: () => void
}) {
  const { data, save } = useTrip()
  const expense = data.expenses.find((e) => e.id === item?.expense_id)
  const [title, setTitle] = useState(item?.title ?? draft?.title ?? '')
  const [count, setCount] = useState(draft?.count ?? String(item?.quantity ?? 1))
  const [unit, setUnit] = useState(item?.unit || 'Stk.')
  const [tags, setTags] = useState(item?.tags ?? draft?.tags ?? [])
  const [links, setLinks] = useState(item?.links ?? draft?.links ?? [])
  const [notes, setNotes] = useState(item?.notes || '')
  const [done, setDone] = useState(!!item?.done)
  const [paid, setPaid] = useState(!!item?.paid)
  const estimatedPrice = item?.estimated_cost || Number(draft?.price) || undefined
  const [amount, setAmount] = useState(() =>
    paymentValue(
      data.trip.currency,
      expense?.amount ?? estimatedPrice,
      expense?.currency ?? item?.currency,
      expense?.exchange_rate ?? item?.exchange_rate,
    ),
  )
  async function submit() {
    const cost = paymentBody(amount, data.trip.currency)
    await save(
      item ? `purchases/${item.id}` : 'purchases',
      item ? 'PATCH' : 'POST',
      {
        title: title.trim(),
        quantity: Number(count),
        unit,
        notes,
        tags,
        links,
        done,
        paid,
        estimated_cost: cost.amount,
        currency: cost.currency,
        exchange_rate: cost.exchange_rate,
      },
      'Anschaffung gespeichert.',
    )
    if (!item) onAdded?.(tags, done)
    onClose()
  }
  return (
    <Modal
      title={item ? 'Anschaffung bearbeiten' : 'Anschaffung planen'}
      onClose={onClose}
      onSubmit={submit}
    >
      <div className="rr-m-grid">
        <Field full label="Anschaffung">
          <input
            autoFocus
            required
            pattern=".*\S.*"
            maxLength={180}
            value={title}
            placeholder="z. B. Gaskocher"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Menge">
          <input
            type="number"
            inputMode="decimal"
            min="0.001"
            step="0.001"
            required
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </Field>
        <Field label="Einheit">
          <input value={unit} placeholder="Stk." onChange={(e) => setUnit(e.target.value)} />
        </Field>
        <MoneyFields
          value={amount}
          base={data.trip.currency}
          onChange={setAmount}
          label={paid ? 'Tatsächlicher Gesamtpreis' : 'Geschätzter Gesamtpreis'}
          optional={!paid}
        />
        <div className="rr-m-tag-field">
          <TagEditor value={tags} onChange={setTags} suggestions={tripTags(data)} />
        </div>
        <ProductLinkEditor value={links} onChange={setLinks} />
        <Field full label="Notizen">
          <textarea rows={2} placeholder="Markdown möglich" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="rr-m-field wide rr-m-checks">
          <label>
            <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> Anschaffung erledigt
          </label>
          <label>
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Bereits bezahlt
          </label>
        </div>
      </div>
    </Modal>
  )
}

export function CompletePurchase({ item, onClose }: { item: Purchase; onClose: () => void }) {
  const { data, save } = useTrip()
  const base = data.trip.currency
  const [value, setValue] = useState(() =>
    paymentValue(base, item.estimated_cost || undefined, item.currency, item.exchange_rate),
  )

  async function submit() {
    const cost = paymentBody(value, base)
    await save(`purchases/${item.id}`, 'PATCH', {
      done: true,
      paid: true,
      estimated_cost: cost.amount,
      currency: cost.currency,
      exchange_rate: cost.exchange_rate,
      ...(!item.paid && { date: dayNow() }),
    }, 'Kauf abgeschlossen.')
    onClose()
  }

  return (
    <Modal title="Kauf abschließen" onClose={onClose} onSubmit={submit} save="Kauf abschließen">
      <div className="rr-m-grid">
        <p className="wide purchase-confirm-name">
          <strong>{item.title}</strong> · {qty(item.quantity)} {item.unit}
        </p>
        <MoneyFields value={value} base={base} onChange={setValue} label="Tatsächlicher Gesamtpreis" />
      </div>
    </Modal>
  )
}
