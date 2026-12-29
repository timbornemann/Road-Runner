import { useEffect, useId, useRef, useState } from 'react'
import { BookOpenText, ChevronDown, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import './place-insights.css'

interface Article {
  title: string
  url: string
  extract: string
  distance_m: number
  image: { url: string; source: string; author: string; license: string; license_url: string } | null
}

function ArticleImage({ image, title }: { image: NonNullable<Article['image']>; title: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <figure>
      <a href={image.source} target="_blank" rel="noreferrer">
        <img src={image.url} alt={'Bild zum Artikel „' + title + '“'} referrerPolicy="no-referrer"
          onError={() => setFailed(true)} />
      </a>
      <figcaption>
        <a href={image.source} target="_blank" rel="noreferrer">Bild von {image.author}</a>
        {' · '}
        <a href={image.license_url} target="_blank" rel="noreferrer">{image.license}</a>
      </figcaption>
    </figure>
  )
}

function distance(metres: number) {
  return metres < 1000 ? Math.round(metres) + ' m'
    : (metres / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' km'
}

function InsightsPanel({ query }: { query: string }) {
  const id = useId()
  const panel = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)
  const [articles, setArticles] = useState<Article[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (!open || articles || failed) return
    const request = new AbortController()
    async function load() {
      try {
        const response = await fetch('/api/geo/info?' + query, { signal: request.signal })
        if (!response.ok) throw new Error()
        const { items } = await response.json()
        if (!Array.isArray(items)) throw new Error()
        if (!request.signal.aborted) setArticles(items)
      } catch {
        if (!request.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => request.abort()
  }, [open, articles, failed, query])

  useEffect(() => {
    // Reveal the expanded content without scrolling the map or the page.
    const element = panel.current
    const scroller = element?.closest('.pl-popup-scroll')
    if (!open || !element || !scroller) return
    const bounds = element.getBoundingClientRect()
    const viewport = scroller.getBoundingClientRect()
    if (bounds.bottom > viewport.bottom)
      scroller.scrollTop += Math.min(bounds.top - viewport.top - 8, bounds.bottom - viewport.bottom + 8)
  }, [open, articles, failed, index])

  const item = articles?.[index]
  return (
    <section className="place-insights" ref={panel}>
      <button type="button" className="pi-toggle" aria-expanded={open} aria-controls={id}
        aria-label="Infos & Bilder" aria-describedby={id + '-source'} onClick={() => setOpen(!open)}>
        <BookOpenText size={17} /> Infos &amp; Bilder
        <small id={id + '-source'}>Wikipedia</small>
        <ChevronDown size={16} />
      </button>
      <div id={id} hidden={!open} className="pi-panel">
        {failed ? (
          <div role="status">
            Wikipedia ist gerade nicht erreichbar.
            <button type="button" className="text-link" onClick={() => setFailed(false)}>Erneut versuchen</button>
          </div>
        ) : !articles ? (
          <p role="status">Suche Artikel in der Nähe …</p>
        ) : !item ? (
          <p role="status">Keine Wikipedia-Artikel in der Nähe gefunden.</p>
        ) : (
          <>
            <div className="pi-pager">
              <span>In der Nähe · {distance(item.distance_m)}</span>
              {articles.length > 1 && (
                <>
                  <button type="button" aria-label="Vorheriger Artikel"
                    onClick={() => setIndex((index + articles.length - 1) % articles.length)}>
                    <ChevronLeft size={17} />
                  </button>
                  {index + 1} / {articles.length}
                  <button type="button" aria-label="Nächster Artikel"
                    onClick={() => setIndex((index + 1) % articles.length)}>
                    <ChevronRight size={17} />
                  </button>
                </>
              )}
            </div>
            <a className="pi-title" href={item.url} target="_blank" rel="noreferrer" aria-live="polite">
              {item.title} <ExternalLink size={14} />
            </a>
            {item.image && <ArticleImage key={item.image.url} image={item.image} title={item.title} />}
            {item.extract && <p>{item.extract}</p>}
            <small>
              <a href={item.url} target="_blank" rel="noreferrer">Wikipedia</a>
              {' · '}
              <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>
            </small>
          </>
        )}
      </div>
    </section>
  )
}

export default function PlaceInsights({ title, lat, lon }: { title: string; lat: number; lon: number }) {
  const query = new URLSearchParams({ lat: String(lat), lon: String(lon), title }).toString()
  return <InsightsPanel key={query} query={query} />
}
