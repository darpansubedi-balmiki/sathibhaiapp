import 'leaflet/dist/leaflet.css'
import { useEffect, useState } from 'react'
import { MapContainer, TileLayer, CircleMarker, useMap, useMapEvents } from 'react-leaflet'
import { useT } from '../lib/app'
import { mapsLink } from './ui'
import { LocateFixed } from 'lucide-react'

const JHAPA: [number, number] = [26.6, 87.9]
type LatLng = { lat: number; lng: number }

function Recenter({ at }: { at: LatLng | null }) {
  const map = useMap()
  useEffect(() => { if (at) map.setView([at.lat, at.lng], Math.max(map.getZoom(), 16)) }, [at?.lat, at?.lng])
  return null
}
function ClickToSet({ onPick }: { onPick: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }) })
  return null
}

/** Shows a pin. When editable, "Use my current location" or tap the map to move it. */
export function MapPicker({ value, onChange, editable = true }: { value: LatLng | null; onChange?: (p: LatLng) => void; editable?: boolean }) {
  const T = useT()
  const [err, setErr] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)

  const locate = () => {
    if (!navigator.geolocation) { setErr(T('This phone cannot share location.', 'यो फोनले लोकेसन दिन सक्दैन।')); return }
    setLocating(true); setErr(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); onChange?.({ lat: pos.coords.latitude, lng: pos.coords.longitude }) },
      () => { setLocating(false); setErr(T('Location permission was refused. Allow location for this site and try again.', 'लोकेसन अनुमति दिइएन। यो साइटलाई लोकेसन अनुमति दिएर फेरि प्रयास गर्नुहोस्।')) },
      { enableHighAccuracy: true, timeout: 20000 },
    )
  }

  return (
    <div className="stack">
      <div className="map">
        <MapContainer center={value ? [value.lat, value.lng] : JHAPA} zoom={value ? 16 : 10} style={{ height: '100%' }} scrollWheelZoom={false}>
          <TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          {value && <CircleMarker center={[value.lat, value.lng]} radius={10} pathOptions={{ color: '#0f5132', fillColor: '#e8b84a', fillOpacity: 1, weight: 3 }} />}
          <Recenter at={value} />
          {editable && onChange && <ClickToSet onPick={onChange} />}
        </MapContainer>
      </div>
      <div className="row wrap">
        {editable && <button type="button" className="btn secondary sm" onClick={locate} disabled={locating}><LocateFixed className="i" size={18} aria-hidden="true" /> {locating ? T('Finding…', 'खोज्दै…') : T('Use my current location', 'हालको लोकेसन प्रयोग गर्नुहोस्')}</button>}
        {value && <a className="btn ghost sm" href={mapsLink(value.lat, value.lng)} target="_blank" rel="noreferrer">{T('Open in Google Maps', 'गुगल म्यापमा खोल्नुहोस्')}</a>}
      </div>
      {editable && <div className="muted small">{T('You can also tap the map to move the pin.', 'पिन सार्न नक्सामा थिच्न पनि सक्नुहुन्छ।')}</div>}
      {err && <div className="error">{err}</div>}
    </div>
  )
}
