import { useId, useRef, useState, type FormEvent, type Ref } from 'react'
import { ListPlus, Plus, SlidersHorizontal } from 'lucide-react'
import { tripTags } from '../Tags'
import { useTrip, type Purchase } from './context'
import { ProductLinkEditor } from './ProductLinks'
import { PurchaseForm } from './PurchaseForm'
import { Field } from './ui'

interface Props {
  titleInput: Ref<HTMLInputElement>
  selectedTag?: string
  onAdded: (tags: string[], done: boolean) => void
}

export default function QuickPurchase({ titleInput, selectedTag, onAdded }: Props) {
  const { data, save } = useTrip()
  const [title, setTitle] = useState('')
  const [count, setCount] = useState('1')
  const [price, setPrice] = useState('')
  const [tagText, setTagText] = useState<string>()
  const [links, setLinks] = useState<NonNullable<Purchase['links']>>([])
  const [details, setDetails] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const listId = useId()
  const currency = data.trip.currency
  const tagValue = tagText ?? selectedTag ?? ''
  const tags = tagValue.split(',').map(tag => tag.trim()).filter(Boolean)

  function added(savedTags: string[], done: boolean) {
    setTitle('')
    setCount('1')
    setPrice('')
    setTagText(undefined)
    setLinks([])
    setError('')
    onAdded(savedTags, done)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await save('purchases', 'POST', {
        title: title.trim(), quantity: Number(count), unit: 'Stk.', estimated_cost: Number(price),
        currency, exchange_rate: 1, tags, links, paid: false, done: false,
      }, 'Anschaffung hinzugefügt.')
      added(tags, false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Speichern fehlgeschlagen.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <aside className="purchase-add" id="purchase-add" aria-label="Schnellerfassung">
      <h2><ListPlus size={21} /> Schnell hinzufügen</h2>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <Field label="Artikelname" full>
            <input ref={titleInput} name="title" value={title} required pattern=".*\S.*" maxLength={180}
              placeholder="z. B. Stirnlampe" autoComplete="off" onChange={event => setTitle(event.target.value)} />
          </Field>
          <Field label="Menge">
            <input type="number" inputMode="decimal" min="0.001" step="0.001"
              required value={count} onChange={event => setCount(event.target.value)} />
          </Field>
          <Field label={`Gesamtpreis (${currency})`}>
            <input type="number" inputMode="decimal" min="0" step="0.01"
              value={price} placeholder="Optional" onChange={event => setPrice(event.target.value)} />
          </Field>
          <Field label="Tags" full>
            <input value={tagValue} list={listId} autoComplete="off" placeholder="Optional, mit Komma trennen"
              onChange={event => setTagText(event.target.value)} />
            <datalist id={listId}>
              {tripTags(data).map(tag => <option value={tag} key={tag} />)}
            </datalist>
          </Field>
          <ProductLinkEditor value={links} onChange={setLinks} />
          {error && <p className="rr-m-error wide" role="alert">{error}</p>}
          <button type="submit" className="rr-m-button primary wide">
            <Plus size={18} /> Hinzufügen
          </button>
          <button type="button" className="purchase-more wide" onClick={() => setDetails(true)}>
            <SlidersHorizontal size={15} /> Mit Details planen
          </button>
        </fieldset>
      </form>
      {details && (
        <PurchaseForm draft={{ title, count, price, tags, links }} onAdded={added} onClose={() => setDetails(false)} />
      )}
    </aside>
  )
}
