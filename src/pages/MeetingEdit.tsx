import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import { todayNepal } from '../lib/bs'
import type { Meeting } from '../lib/types'
import { Field, TopBar, useAction } from '../components/ui'
import { BSDateInput } from '../components/BSDateInput'
import { MapPicker } from '../components/MapPicker'

function nepalTime(ts: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ts))
}

export default function MeetingEdit() {
  const { id } = useParams()
  const T = useT()
  const nav = useNavigate()
  const roles = useRoles()
  const [title, setTitle] = useState(T('Monthly meeting', 'मासिक बैठक'))
  const [date, setDate] = useState<string | null>(null)
  const [time, setTime] = useState('16:00')
  const [place, setPlace] = useState('')
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [agenda, setAgenda] = useState('')
  const { busy, error, run } = useAction()

  useEffect(() => {
    if (!id) return
    supabase.from('meetings').select('*').eq('id', id).maybeSingle().then(({ data }) => {
      const m = data as Meeting
      if (!m) return
      setTitle(m.title); setDate(todayNepal(new Date(m.starts_at))); setTime(nepalTime(m.starts_at))
      setPlace(m.location_text); setAgenda(m.agenda ?? '')
      if (m.location_lat != null && m.location_lng != null) setPin({ lat: m.location_lat, lng: m.location_lng })
    })
  }, [id])

  const startsAt = date ? `${date}T${time}:00+05:45` : null
  const hoursAhead = startsAt ? (new Date(startsAt).getTime() - Date.now()) / 3600e3 : null

  return (
    <>
      <TopBar title={id ? T('Edit meeting', 'बैठक सम्पादन') : T('New meeting', 'नयाँ बैठक')} back />
      <form className="page" onSubmit={(e) => { e.preventDefault(); run(async () => {
        if (!startsAt) throw new Error(T('Choose a date', 'मिति छान्नुहोस्'))
        const row = { title, starts_at: new Date(startsAt).toISOString(), location_text: place, location_lat: pin?.lat ?? null, location_lng: pin?.lng ?? null, agenda: agenda || null }
        const saved = id
          ? must(await supabase.from('meetings').update(row).eq('id', id).select('*').single())
          : must(await supabase.from('meetings').insert(row).select('*').single())
        const m = saved as Meeting
        await notify(m.status === 'approved' ? 'meeting_approved' : 'meeting_proposed', m.id)
        nav(`/meetings/${m.id}`, { replace: true })
      }) }}>
        <div className="card form">
          <Field label={T('Title', 'शीर्षक')}><input required value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={T('Date (BS)', 'मिति (वि.सं.)')}><BSDateInput value={date} onChange={setDate} minYear={2083} /></Field>
          <Field label={T('Time', 'समय')}><input type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          {hoursAhead !== null && hoursAhead < 72 && hoursAhead > 0 && <div className="alert small">{T('The constitution asks for at least 72 hours notice before a meeting.', 'विधान अनुसार बैठकको सूचना कम्तीमा ७२ घण्टा अगाडि दिनुपर्छ।')}</div>}
          <Field label={T('Place', 'स्थान')}><input required value={place} onChange={(e) => setPlace(e.target.value)} placeholder={T('e.g. Ram’s house, Birtamod', 'जस्तै: रामको घर, बिर्तामोड')} /></Field>
          <MapPicker value={pin} onChange={setPin} />
          <Field label={T('Agenda', 'छलफलका विषय')}><textarea value={agenda} onChange={(e) => setAgenda(e.target.value)} /></Field>
        </div>
        {!roles.isChairman && <div className="muted small">{T('The chairman will be asked to approve the date and place. Members are notified once approved.', 'मिति र स्थान संयोजकले स्वीकृत गरेपछि सबै सदस्यलाई सूचना जान्छ।')}</div>}
        {error && <div className="error">{error}</div>}
        <button className="btn block" disabled={busy}>{roles.isChairman ? T('Save and notify members', 'सेभ गरी सदस्यलाई सूचना दिनुहोस्') : T('Send to chairman', 'संयोजकलाई पठाउनुहोस्')}</button>
      </form>
    </>
  )
}
