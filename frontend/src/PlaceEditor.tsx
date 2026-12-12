import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ImagePlus, Plus, Trash2, X } from 'lucide-react'
import { api, type Place, type TripData } from './shared'
import { TagEditor, tripTags } from './Tags'
import { categoryIcon, placeCategories, SymbolPicker, type SymbolType } from './PlaceSymbols'
import { EditorPanel } from './MapEditor'
import LocationPicker, { readCoordinates } from './LocationPicker'
import type { GeoResult } from './PlacesMap'
import './places.css'

interface Props {
  data: TripData
  existing?: Place
  initial?: Partial<Place>
  createLinked?: (fields: Partial<Place>) => Promise<Place>
  onClose: () => void
  onSaved: (place: Place) => void | Promise<void>
}
async function multipart<T>(url: string, method: string, body: FormData): Promise<T> {
  const response = await fetch(url, { method, body })
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.detail
    throw new Error(
      typeof detail === 'string' ? detail : 'Speichern fehlgeschlagen (' + response.status + ').',
    )
  }
  return response.json()
}
export default function PlaceEditor({ data, existing, initial, createLinked, onClose, onSaved }: Props) {
  const start = initial ?? existing
  const [title, setTitle] = useState(start?.title ?? '')
  const [category, setCategory] = useState(start?.category || 'Ort')
  const [address, setAddress] = useState(start?.address ?? '')
  const [lat, setLat] = useState(start?.lat?.toString() ?? '')
  const [lon, setLon] = useState(start?.lon?.toString() ?? '')
  const [source, setSource] = useState<Partial<Place> | undefined>(
    existing && initial && (initial.lat !== existing.lat || initial.lon !== existing.lon) ? undefined : start,
  )
  const [description, setDescription] = useState(start?.description ?? '')
  const [tags, setTags] = useState(start?.tags ?? [])
  const [links, setLinks] = useState(start?.links ?? [])
  const [iconType, setIconType] = useState<SymbolType>(start?.icon_type ?? 'lucide')
  const [icon, setIcon] = useState(start?.icon || categoryIcon(category))
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [removeImage, setRemoveImage] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  // A linked creation and its optional upload are separate requests. Remember the committed id for retries.
  const [stored, setStored] = useState(existing)
  const linked = Boolean(createLinked && stored)
  const root = '/api/trips/' + data.trip.id + '/places'
  useEffect(() => {
    if (!file) {
      setPreview('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  function changeCategory(value: string) {
    if (iconType === 'lucide' && icon === categoryIcon(category)) setIcon(categoryIcon(value))
    setCategory(value)
  }
  function setLocation(latitude: string, longitude: string, item?: GeoResult) {
    setLat(latitude)
    setLon(longitude)
    setError('')
    if (item) {
      // Preserve a personal name or icon when correcting a saved place.
      if (!title.trim() || (!existing && title === source?.title)) setTitle(item.title)
      if (!existing && (category === 'Ort' || category === source?.category)) changeCategory(item.category)
      setAddress(item.address)
      setSource(item)
    } else {
      setSource(undefined)
    }
  }
  async function close() {
    if (saving.current) return
    if (!createLinked || !stored) return onClose()
    // The notebook link already exists, even if the image upload failed.
    saving.current = true
    setBusy(true)
    try {
      await onSaved(stored)
    } catch {
      // The app reports a failed refresh globally. Keep the way back available offline.
      onClose()
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving.current) return
    const point = readCoordinates(lat, lon)
    if (!title.trim()) {
      setError('Gib dem Ort einen Namen.')
      return
    }
    if (source?.osm_id && source.osm_type) {
      const match = data.places.find(p => p.osm_id === source.osm_id && p.osm_type === source.osm_type)
      if (match && match.id !== stored?.id) {
        setError('Dieser Ort ist schon als „' + match.title + '“ gespeichert. Wähle eine andere Position oder bearbeite den vorhandenen Ort.')
        return
      }
    }
    if ((lat.trim() || lon.trim()) && !point) {
      setError('Gib ein gültiges Koordinatenpaar an oder lass beide Felder leer.')
      return
    }
    const cleanedLinks = links
      .filter((link) => link.label.trim() || link.url.trim())
      .map((link) => ({ label: link.label.trim(), url: link.url.trim() }))
    if (file && file.size > 12 * 1024 * 1024) {
      setError('Das Titelbild darf bis zu 12 MiB groß sein.')
      return
    }
    for (const link of cleanedLinks) {
      if (!/^https?:\/\//i.test(link.url) || !URL.canParse(link.url)) {
        setError('Gib einen vollständigen Weblink mit https:// oder http:// ein.')
        return
      }
      if (!link.label) link.label = new URL(link.url).hostname.slice(0, 250)
    }
    saving.current = true
    setBusy(true)
    setError('')
    const fields = {
      title: title.trim(),
      category,
      description,
      address,
      lat: point?.[0] ?? null,
      lon: point?.[1] ?? null,
      tags,
      links: cleanedLinks,
      icon_type: iconType,
      icon,
      osm_type: source?.osm_type ?? null,
      osm_id: source?.osm_id ?? null,
    }
    try {
      const prior = stored
      const path = prior ? root + '/' + prior.id : root
      let place: Place
      if (createLinked && !prior) {
        place = await createLinked(fields)
        setStored(place)
        if (file) {
          const form = new FormData()
          form.set('file', file)
          place = await multipart<Place>(path + '/' + place.id + '/image', 'PUT', form)
        }
      } else if (file) {
        const form = new FormData()
        form.set('payload', JSON.stringify(fields))
        form.set('file', file)
        place = await multipart<Place>(path + '/with-image', prior ? 'PATCH' : 'POST', form)
      } else {
        place = await api<Place>(path, prior ? 'PATCH' : 'POST', fields)
        setStored(place)
        if (prior?.image && removeImage) await api(path + '/image', 'DELETE')
      }
      setStored(place)
      await onSaved(place)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  const img = preview || (!removeImage && existing?.image?.url)
  return (
    <EditorPanel
      title={existing ? 'Ort bearbeiten' : 'Ort anlegen'}
      busy={busy}
      onClose={close}
    >
      <form onSubmit={save} className="pl-editor">
        <fieldset disabled={busy}>
          <div className="pl-editor-pair">
            <label className="field">
              Name
              <input
                required
                maxLength={250}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="z. B. Aussichtspunkt am Fjord"
              />
            </label>
            <label className="field">
              Adresse
              <input value={address} maxLength={500} onChange={(e) => setAddress(e.target.value)} />
            </label>
          </div>
          <LocationPicker lat={lat} lon={lon} onChange={setLocation} places={data.places} disabled={busy}
            searchHint={address.trim() || title.trim()} />
          <div className="pl-editor-pair">
            <label className="field">
              Kategorie
              <select
                aria-label="Kategorie"
                value={category}
                onChange={(e) => changeCategory(e.target.value)}
              >
                {[...new Set([...placeCategories, category])].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <SymbolPicker
              type={iconType}
              value={icon}
              change={(type, value) => {
                setIconType(type)
                setIcon(value)
              }}
            />
          </div>
          <label className="field">
            Beschreibung (Markdown)
            <textarea
              rows={3}
              value={description}
              maxLength={16000}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <TagEditor value={tags} onChange={setTags} suggestions={tripTags(data)} />
          <div className="pl-field-block">
            <div className="pl-field-head">
              <h3>Weblinks</h3>
              <button
                type="button"
                className="text-link"
                onClick={(e) => {
                  const panel = e.currentTarget.closest('.pl-field-block')
                  setLinks([...links, { label: '', url: '' }])
                  requestAnimationFrame(() => panel?.querySelector<HTMLInputElement>('.pl-link-fields:last-child input[type="url"]')?.focus())
                }}
              >
                <Plus size={14} /> Link hinzufügen
              </button>
            </div>
            {links.map((link, i) => (
              <div className="pl-link-fields" key={i}>
                <input
                  aria-label={'Beschriftung für Link ' + (i + 1)}
                  value={link.label}
                  maxLength={250}
                  placeholder="Beschriftung"
                  onChange={(e) =>
                    setLinks(links.map((l, j) => (j === i ? { ...l, label: e.target.value } : l)))
                  }
                />
                <input
                  aria-label={'Adresse für Link ' + (i + 1)}
                  type="url"
                  maxLength={4096}
                  value={link.url}
                  placeholder="https://…"
                  onChange={(e) =>
                    setLinks(links.map((l, j) => (j === i ? { ...l, url: e.target.value } : l)))
                  }
                />
                <button
                  type="button"
                  className="btn-icon"
                  aria-label={'Link ' + (i + 1) + ' entfernen'}
                  onClick={() => setLinks(links.filter((_, j) => i !== j))}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
          <div className="pl-field-block">
            <div className="pl-field-head">
              <h3>Titelbild</h3>
              {img && (
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    setFile(null)
                    setRemoveImage(true)
                  }}
                >
                  <Trash2 size={14} /> Bild entfernen
                </button>
              )}
            </div>
            {img && <img alt="Vorschau des Titelbilds" src={img} className="pl-preview" />}
            <label className="pl-upload">
              <ImagePlus size={18} />
              {img ? 'Bild ersetzen' : 'Bild auswählen'}
              <input
                type="file"
                aria-label="Titelbild hochladen"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => {
                  const next = e.target.files?.[0]
                  if (next) {
                    setFile(next)
                    setRemoveImage(false)
                  }
                  e.target.value = ''
                }}
              />
            </label>
          </div>
        </fieldset>
        {linked && !busy && (
          <p>Der Ort ist bereits gespeichert und im Planungsheft verknüpft.
            {file && !stored?.image && ' Das Titelbild fehlt noch. Du kannst es ersetzen oder ohne Bild zurückkehren.'}</p>
        )}
        {error && (
          <p className="rr-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>
            {linked ? 'Zurück zum Heft' : 'Abbrechen'}
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichert …' : 'Ort speichern'}
          </button>
        </div>
      </form>
    </EditorPanel>
  )
}
