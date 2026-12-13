import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, FileJson, FolderOpen } from 'lucide-react'
import { api, Modal, tripDates, type Trip, type TripData } from './shared'
import './trip-transfer.css'

export const exportNotice = 'Die Exportdatei enthält auch private Notizen, Medien und Finanzdaten. Teile sie nur mit vertrauten Personen.'

export function TripExport({ trip, compact, onDownload }: { trip: Trip; compact?: boolean; onDownload?: () => void }) {
  const label = compact ? trip.name + ' exportieren' : 'Reise exportieren'
  return (
    <a className={compact ? 'btn-icon' : 'side-export'} href={'/api/trips/' + trip.id + '/export'} download
      title={label + ' · ' + exportNotice} aria-label={label} onClick={onDownload}>
      <ArrowDownToLine size={17} />
      {!compact && label}
    </a>
  )
}

const MiB = 1024 ** 2
const maxBytes = 2 * 1024 * MiB

function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + ' Byte'
  const unit = bytes >= MiB ? MiB : 1024
  const value = (bytes / unit).toLocaleString('de-DE', { maximumFractionDigits: 1 })
  return value + (unit === MiB ? ' MiB' : ' KiB')
}

interface ImportProps {
  trips: Trip[]
  close: () => void
  imported: (id: number) => Promise<void>
}

interface Preview {
  name: string
  dates: string
  counts: string
}

async function previewTrip(file: File): Promise<Preview | undefined> {
  // Road-Runner streams binary attachments at the end. Read only the first MiB and
  // fall back to the filename when even the metadata doesn't fit in that window.
  const head = await file.slice(0, MiB).text()
  const end = head.indexOf(',"journal_media_content":{')
  if (end < 0 && file.size > MiB) return
  const data: Partial<TripData> | null = JSON.parse(end < 0 ? head : head.slice(0, end) + '}')
  const trip = data?.trip
  if (typeof trip?.name !== 'string' || !Array.isArray(data?.stops)) return
  const stops = data.stops.filter(stop => !stop?.saved).length
  const includesVariants = data.stops.some(stop => !stop?.saved && stop?.variant_id != null)
  const places = Array.isArray(data.places) ? data.places.length : data.stops.length
  const entries = Array.isArray(data.journal_entries) ? data.journal_entries.length : 0
  const counts = [
    places === 1 ? '1 Ort' : places + ' Orte',
    (stops === 1 ? '1 Stopp' : stops + ' Stopps') + (includesVariants ? ' inkl. Varianten' : ''),
    entries === 1 ? '1 Tagebucheintrag' : entries + ' Tagebucheinträge',
  ]
  return { name: trip.name.slice(0, 250), dates: tripDates(trip), counts: counts.join(' · ') }
}

export function TripImport({ trips, close, imported }: ImportProps) {
  const input = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState<Preview>()
  const [name, setName] = useState('')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // The preview is optional. Only the server validates the full export.
  useEffect(() => {
    if (!file) return
    let active = true
    void previewTrip(file).then(result => {
      if (active) setPreview(result)
    }).catch(() => {})
    return () => { active = false }
  }, [file])

  function select(files: FileList | null) {
    if (submitting.current || !files?.length) return
    const candidate = files[0]
    let issue = ''
    if (files.length > 1) issue = 'Wähle immer nur eine Reise aus.'
    else if (!/\.json$/i.test(candidate.name)) issue = 'Wähle eine JSON-Datei aus einem Road-Runner-Export.'
    else if (!candidate.size) issue = 'Diese Datei ist leer. Wähle eine andere Exportdatei.'
    else if (candidate.size > maxBytes) issue = 'Die Exportdatei darf höchstens 2 GiB groß sein.'
    setPreview(undefined)
    setError(issue)
    setFile(issue ? undefined : candidate)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!file || submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    const query = name.trim() ? '?' + new URLSearchParams({ name: name.trim() }) : ''
    try {
      const trip = await api<Trip>('/api/trips/import' + query, 'POST', file)
      await imported(trip.id)
    } catch (reason) {
      setError(reason instanceof TypeError
        ? 'Die Verbindung wurde unterbrochen. Prüfe vor einem neuen Versuch, ob die Reise schon importiert wurde.'
        : (reason as Error).message)
      submitting.current = false
      setBusy(false)
    }
  }

  const duplicate = trips.some(trip => trip.name === (name.trim() || preview?.name))
  return (
    <Modal title="Reise importieren" onClose={close} busy={busy}>
      <form className="trip-import" onSubmit={submit}
        onDragOver={event => {
          event.preventDefault()
          if (!busy && event.dataTransfer.types.includes('Files')) setDragging(true)
        }}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false)
        }}
        onDrop={event => {
          event.preventDefault()
          setDragging(false)
          select(event.dataTransfer.files)
        }}>
        <p>Du erhältst eine eigene Kopie. Bestehende Reisen bleiben unverändert.</p>
        <input ref={input} hidden type="file" accept=".json,application/json" aria-label="JSON-Datei auswählen"
          disabled={busy} onChange={event => {
            select(event.currentTarget.files)
            event.currentTarget.value = ''
          }} />
        <button type="button" className="trip-import-file" data-dragging={dragging}
          disabled={busy} onClick={() => input.current?.click()}>
          <FileJson size={28} />
          {file && <span className="trip-file-name"><strong title={file.name}>{file.name}</strong>{fileSize(file.size)}</span>}
          <span className="trip-file-prompt"><FolderOpen size={16} /><span>{file ? 'Datei wechseln' : 'JSON-Datei auswählen'}</span></span>
          {!file && <small><span className="trip-drop-hint">Datei hierher ziehen · </span>Road-Runner-Export bis 2 GiB</small>}
        </button>
        {preview && <div className="trip-import-preview" role="status">
          <strong>{preview.name}</strong>
          <span>{preview.dates}</span>
          <span>{preview.counts}</span>
        </div>}
        {file && (
          <label className="field">
            Reisename (optional)
            <input maxLength={250} placeholder="Name aus der Datei" disabled={busy}
              value={name} onChange={event => setName(event.target.value)} />
          </label>
        )}
        {duplicate && !busy && !error && <p className="rr-field-note">Diesen Namen gibt es schon. Du kannst die Kopie umbenennen.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {busy && <p role="status">Die Reise wird importiert. Lass diese Seite geöffnet, bis der Import abgeschlossen ist.</p>}
        <div className="actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>Abbrechen</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !file}>
            <ArrowUpFromLine size={16} />{busy ? 'Import läuft …' : 'Als neue Reise importieren'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
