export interface GeoResult {
  title: string
  address: string
  lat: number
  lon: number
  category: string
  osm_type: 'node' | 'way' | 'relation' | null
  osm_id: number | null
}

export interface Viewport {
  north: number
  south: number
  east: number
  west: number
  lat: number
  lon: number
}

export const geoKey = (r: GeoResult) =>
  r.osm_type && r.osm_id ? r.osm_type + '/' + r.osm_id : r.title + '/' + r.lat + '/' + r.lon

interface ResponseData {
  items: GeoResult[]
  source?: string
  truncated?: boolean
}

export async function queryPoints(service: 'search' | 'nearby', params: URLSearchParams, signal: AbortSignal): Promise<ResponseData> {
  const response = await fetch('/api/geo/' + service + '?' + params, { signal })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !Array.isArray(payload?.items)) {
    throw new Error(typeof payload?.detail === 'string' ? payload.detail : 'Die Ortssuche ist gerade nicht erreichbar.')
  }
  const unique = new Map((payload.items as GeoResult[]).map(item => [geoKey(item), item]))
  return { ...payload, items: [...unique.values()] }
}

export function searchParams(term: string, center?: Pick<Viewport, 'lat' | 'lon'> | null) {
  const params = new URLSearchParams({ q: term.trim() })
  if (center) {
    params.set('lat', center.lat.toFixed(3))
    params.set('lon', center.lon.toFixed(3))
  }
  return params
}
