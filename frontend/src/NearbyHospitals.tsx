import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, LocateFixed, MapPin, Navigation, PhoneCall, RefreshCw } from 'lucide-react'

declare global { interface Window { L?: any } }

type Coordinates = { lat: number; lng: number }
type TravelMode = 'driving' | 'walking'
type SortMode = 'fastest' | 'nearest' | 'traffic'
type Facility = {
  id: string; name: string; address: string; location: Coordinates; category: 'Hospital' | 'Clinic'
  phone?: string; distanceKm?: number; travelMinutes?: number; routeAvailable?: boolean; traffic: 'Low' | 'Moderate' | 'Heavy' | 'Unknown'
}

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
const OSRM_URL = 'https://router.project-osrm.org'
const WALKING_OSRM_URL = 'https://routing.openstreetmap.de/routed-foot'
let leafletLoader: Promise<void> | null = null

function loadLeaflet() {
  if (window.L) return Promise.resolve()
  if (leafletLoader) return leafletLoader
  leafletLoader = new Promise<void>((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet]')) {
      const css = document.createElement('link')
      css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; css.dataset.leaflet = 'true'
      document.head.appendChild(css)
    }
    const script = document.createElement('script')
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; script.async = true
    script.onload = () => resolve()
    script.onerror = () => { leafletLoader = null; reject(new Error('Could not load the OpenStreetMap display. Check your internet connection and try again.')) }
    document.head.appendChild(script)
  })
  return leafletLoader
}

function getCoordinates(element: any): Coordinates | null {
  const point = element.type === 'node' ? element : element.center
  return point && Number.isFinite(point.lat) && Number.isFinite(point.lon) ? { lat: point.lat, lng: point.lon } : null
}

function facilityFromElement(element: any): Facility | null {
  const tags = element.tags || {}
  const location = getCoordinates(element)
  if (!location) return null
  const category = tags.amenity === 'hospital' || tags.healthcare === 'hospital' ? 'Hospital' : 'Clinic'
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ')
  const address = [street, tags['addr:city'] || tags['addr:town'] || tags['addr:village']].filter(Boolean).join(', ') || tags['addr:full'] || 'Address not listed in OpenStreetMap'
  return {
    id: `${element.type}/${element.id}`, name: tags.name || tags['name:en'] || (category === 'Hospital' ? 'Unnamed hospital' : 'Unnamed clinic'),
    address, location, category, phone: tags.phone || tags['contact:phone'] || tags.mobile || tags['contact:mobile'], traffic: 'Unknown',
  }
}

function straightLineKm(from: Coordinates, to: Coordinates) {
  const rad = (value: number) => value * Math.PI / 180
  const dLat = rad(to.lat - from.lat), dLng = rad(to.lng - from.lng)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

async function loadNearbyFacilities(location: Coordinates) {
  const query = `[out:json][timeout:25];(nwr(around:25000,${location.lat},${location.lng})["amenity"~"^(hospital|clinic|doctors)$"];nwr(around:25000,${location.lat},${location.lng})["healthcare"~"^(hospital|clinic|doctor)$"];);out center tags;`
  const response = await fetch(OVERPASS_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: `data=${encodeURIComponent(query)}` })
  if (!response.ok) throw new Error('OpenStreetMap search is busy right now. Please refresh in a moment.')
  const data = await response.json()
  const unique = new Map<string, Facility>()
  for (const element of data.elements || []) {
    const place = facilityFromElement(element)
    if (place) unique.set(place.id, place)
  }
  return [...unique.values()].map(place => ({ ...place, distanceKm: straightLineKm(location, place.location) })).sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0)).slice(0, 20)
}

async function addRoutes(location: Coordinates, facilities: Facility[], mode: TravelMode) {
  if (!facilities.length) return facilities
  const service = mode === 'walking' ? WALKING_OSRM_URL : OSRM_URL
  const profile = mode === 'walking' ? 'driving' : 'driving'
  const destinations = facilities.map(place => `${place.location.lng},${place.location.lat}`)
  const coords = [`${location.lng},${location.lat}`, ...destinations].join(';')
  const url = `${service}/table/v1/${profile}/${coords}?sources=0&destinations=${facilities.map((_, i) => i + 1).join(';')}&annotations=distance,duration`
  const response = await fetch(url)
  if (!response.ok) throw new Error('Road route estimates are temporarily unavailable.')
  const data = await response.json()
  if (data.code !== 'Ok') throw new Error('Road route estimates are unavailable for this area.')
  return facilities.map((place, index) => ({
    ...place,
    distanceKm: data.distances?.[0]?.[index] == null ? place.distanceKm : data.distances[0][index] / 1000,
    travelMinutes: data.durations?.[0]?.[index] == null ? undefined : data.durations[0][index] / 60,
    routeAvailable: data.distances?.[0]?.[index] != null,
    // OSRM estimates use its routing data and do not include live traffic.
    traffic: 'Unknown' as const,
  }))
}

export default function NearbyHospitals() {
  const mapElement = useRef<HTMLDivElement>(null)
  const map = useRef<any>(null)
  const layers = useRef<any>(null)
  const [location, setLocation] = useState<Coordinates | null>(null)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const [facilities, setFacilities] = useState<Facility[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<TravelMode>('driving')
  const [sort, setSort] = useState<SortMode>('fastest')
  const [refreshKey, setRefreshKey] = useState(0)

  function refreshLocation() {
    setError('')
    if (!navigator.geolocation) { setError('Location is not available in this browser.'); return }
    setLoading(true)
    navigator.geolocation.getCurrentPosition(position => {
      setLocation({ lat: position.coords.latitude, lng: position.coords.longitude })
      setAccuracy(position.coords.accuracy)
      setRefreshKey(value => value + 1)
    }, reason => {
      setLoading(false)
      setError(reason.code === reason.PERMISSION_DENIED ? 'Location permission was denied. Allow it in your browser settings, then refresh.' : 'Could not get your location. Please try again.')
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })
  }

  useEffect(() => { refreshLocation() }, [])

  useEffect(() => {
    if (!location) return
    let cancelled = false
    setLoading(true); setError('')
    ;(async () => {
      try {
        let results: Facility[] = await loadNearbyFacilities(location)
        if (!results.length) { if (!cancelled) setFacilities([]); return }
        try { results = await addRoutes(location, results, mode) }
        catch (routeError) {
          results = results.map(place => ({ ...place, routeAvailable: false }))
          if (!cancelled) setError(routeError instanceof Error ? `${routeError.message} Showing straight-line distances.` : 'Route estimates unavailable. Showing straight-line distances.')
        }
        if (!cancelled) setFacilities(results)
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'Could not search OpenStreetMap.')
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [location, mode, refreshKey])

  const ranked = useMemo(() => [...facilities].sort((a, b) => {
    if (sort === 'nearest') return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || (a.travelMinutes ?? Infinity) - (b.travelMinutes ?? Infinity)
    if (sort === 'traffic') {
      const trafficRank = (value: Facility['traffic']) => ({ Low: 0, Moderate: 1, Heavy: 2, Unknown: 3 })[value]
      return trafficRank(a.traffic) - trafficRank(b.traffic) || (a.travelMinutes ?? Infinity) - (b.travelMinutes ?? Infinity) || (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
    }
    return (a.travelMinutes ?? Infinity) - (b.travelMinutes ?? Infinity) || (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
  }), [facilities, sort])

  useEffect(() => {
    if (!location || !mapElement.current) return
    let cancelled = false
    loadLeaflet().then(() => {
      if (cancelled || !mapElement.current || !window.L) return
      const L = window.L
      if (!map.current) {
        map.current = L.map(mapElement.current).setView([location.lat, location.lng], 13)
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map.current)
        layers.current = L.layerGroup().addTo(map.current)
      } else map.current.setView([location.lat, location.lng], 13)
      layers.current.clearLayers()
      const youIcon = L.divIcon({ className: 'you-map-marker', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] })
      L.marker([location.lat, location.lng], { icon: youIcon, zIndexOffset: 1000 }).bindPopup('<b>You are here</b><br>Your current location').addTo(layers.current).openPopup()
      if (accuracy) L.circle([location.lat, location.lng], { radius: accuracy, color: '#2563eb', fillColor: '#2563eb', fillOpacity: 0.1, weight: 1 }).addTo(layers.current)
      ranked.forEach((place, index) => {
        const icon = L.divIcon({ className: 'facility-map-marker', html: `<span>${index + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 26] })
        const phone = place.phone ? `<br><a href="tel:${place.phone.replace(/[^+\d]/g, '')}">${place.phone}</a>` : ''
        L.marker([place.location.lat, place.location.lng], { icon }).bindPopup(`<b>${place.name.replace(/[<>]/g, '')}</b><br>${place.category}${phone}`).addTo(layers.current)
      })
      if (!ranked.length) map.current.setView([location.lat, location.lng], 13)
      setTimeout(() => map.current?.invalidateSize(), 0)
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : 'Could not load map.') })
    return () => { cancelled = true }
  }, [location, accuracy, ranked])

  function directionsUrl(place: Facility) {
    const engine = mode === 'walking' ? 'fossgis_osrm_foot' : 'fossgis_osrm_car'
    return `https://www.openstreetmap.org/directions?engine=${engine}&route=${location?.lat},${location?.lng};${place.location.lat},${place.location.lng}`
  }

  return <section className="nearby-section" id="nearby-hospitals">
    <div className="nearby-heading"><div><div className="eyebrow section-eyebrow">CARE AROUND YOU</div><h2>Nearby <span className="serif-accent">hospitals.</span></h2><p>OpenStreetMap facilities, ranked by route estimates from your current location.</p></div><button className="primary-button nearby-find" onClick={refreshLocation} disabled={loading}><RefreshCw size={15}/>{loading ? 'Updating routes…' : 'Refresh location & routes'}</button></div>
    <div className="nearby-controls"><label>Travel mode<select value={mode} onChange={event => setMode(event.target.value as TravelMode)}><option value="driving">Driving</option><option value="walking">Walking</option></select></label><label>Sort by<select value={sort} onChange={event => setSort(event.target.value as SortMode)}><option value="fastest">Fastest arrival</option><option value="nearest">Nearest distance</option><option value="traffic">Lowest traffic</option></select></label><span className="traffic-disclaimer">Traffic: Unknown — route service does not provide live traffic.</span></div>
    {error && <div className="nearby-message" role="status"><MapPin size={16}/><span>{error}</span></div>}
    <div className="nearby-results"><div className="nearby-map-wrap"><div className="hospital-map" ref={mapElement} aria-label="OpenStreetMap showing your current location and nearby hospitals and clinics"/><div className="nearby-map-legend"><span><i className="you-location-dot"/>You are here</span><span><i className="hospital-location-dot"/>Hospitals and clinics</span></div></div><div className="hospital-list"><div className="hospital-list-heading"><b>Hospitals &amp; clinics near you</b><span>{ranked.length} places within 25 km · ranked by {sort === 'nearest' ? 'road distance' : sort === 'traffic' ? 'traffic status, then time' : 'estimated travel time'}</span></div>{loading ? <p className="hospital-list-empty">Finding nearby places and route estimates…</p> : ranked.length ? ranked.map((place, index) => <article className={`hospital-item ${index === 0 ? 'hospital-recommended' : ''}`} key={place.id}><span className="hospital-number">{index + 1}</span><div className="hospital-info"><b>{place.name}</b>{index === 0 && <span className="best-route-label">{place.travelMinutes != null ? 'Best Route' : 'Nearest option'}</span>}<p>{place.address}</p><div className="hospital-tags"><span>{place.category}</span><span>{place.distanceKm != null ? `${place.distanceKm.toFixed(1)} km ${place.routeAvailable === false ? 'straight-line' : 'by road'}` : 'Distance unavailable'}</span><span>{place.travelMinutes != null ? `~${Math.max(1, Math.round(place.travelMinutes))} min ${mode === 'walking' ? 'walk' : 'drive'}` : 'Time unavailable'}</span><span className="traffic-unknown">Traffic: {place.traffic}</span>{place.phone && <a href={`tel:${place.phone.replace(/[^+\d]/g, '')}`}>Call {place.phone}</a>}</div></div><a className="directions-link" href={directionsUrl(place)} target="_blank" rel="noreferrer" aria-label={`Open ${mode} directions to ${place.name}`}><Navigation size={16}/></a></article>) : <p className="hospital-list-empty">{error ? 'Nearby results could not be loaded.' : 'No hospitals or clinics found within 25 km.'}</p>}</div></div>
    <p className="nearby-attribution">Map and facility data © OpenStreetMap contributors. Facility names and phone numbers depend on OpenStreetMap entries.</p>
    <p className="nearby-emergency"><PhoneCall size={14}/> For emergencies, call <a href="tel:108">108</a>.</p>
  </section>
}
