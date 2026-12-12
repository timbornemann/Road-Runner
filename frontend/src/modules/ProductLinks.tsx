import { useLayoutEffect, useRef } from 'react'
import { ExternalLink, Plus, X } from 'lucide-react'
import type { Purchase } from './context'
import { Field, IconButton } from './ui'
import './product-links.css'

type Links = NonNullable<Purchase['links']>

export function ProductLinkEditor({ value, onChange }: { value: Links; onChange: (links: Links) => void }) {
  const editor = useRef<HTMLDivElement>(null)
  const focusIndex = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (focusIndex.current === null) return
    const inputs = editor.current?.querySelectorAll<HTMLInputElement>('input[type="url"]')
    const target = inputs?.[focusIndex.current] ?? editor.current?.querySelector('.product-link-add')
    if (target instanceof HTMLElement) target.focus()
    focusIndex.current = null
  }, [value.length])

  function update(index: number, patch: Partial<Links[number]>) {
    onChange(value.map((link, i) => i === index ? { ...link, ...patch } : link))
  }

  return (
    <div className="product-link-editor" ref={editor}>
      {value.map(({ url, label }, index) => (
        <div key={index} className="product-link-row">
          <Field label={`Produktlink ${index + 1}`}>
            <input type="url" required inputMode="url" spellCheck={false} autoComplete="off"
              maxLength={4096} placeholder="https://…" value={url}
              pattern="[Hh][Tt][Tt][Pp][Ss]?://.+"
              title="Bitte eine Webadresse mit https:// oder http:// eingeben."
              onChange={event => update(index, { url: event.target.value })} />
          </Field>
          <Field label="Bezeichnung (optional)">
            <input aria-label={`Bezeichnung für Link ${index + 1}`} maxLength={250}
              placeholder={index ? 'z. B. Alternative' : 'z. B. Favorit'} value={label}
              onChange={event => update(index, { label: event.target.value })} />
          </Field>
          <IconButton icon={X} danger label={`Produktlink ${index + 1} entfernen`} onClick={() => {
            focusIndex.current = index
            onChange(value.filter((_, i) => i !== index))
          }} />
        </div>
      ))}
      <button className="product-link-add" type="button" aria-label="Produktlink hinzufügen"
        onClick={() => {
          focusIndex.current = value.length
          onChange([...value, { url: '', label: '' }])
        }}>
        <Plus size={17} /> Produktlink hinzufügen
      </button>
    </div>
  )
}

export function ProductLinks({ links }: { links: Purchase['links'] }) {
  if (!links?.length) return null
  return (
    <div className="purchase-links">
      {links.map(({ url, label }, index) => {
        let destination: URL
        try {
          destination = new URL(url)
        } catch {
          return null
        }
        if (!['http:', 'https:'].includes(destination.protocol) || destination.username || destination.password) return null
        return (
          <a key={index} href={url} target="_blank" rel="noopener noreferrer" title={url}>
            <ExternalLink size={16} aria-hidden />
            <span>{label || destination.hostname}{label && <small>{destination.hostname}</small>}</span>
          </a>
        )
      })}
    </div>
  )
}
