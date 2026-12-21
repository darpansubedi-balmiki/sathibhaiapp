import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useRoles, useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { formatDateTimeBS } from '../lib/bs'
import type { Meeting } from '../lib/types'
import { Empty, TopBar } from '../components/ui'
import { CalendarDays, MapPin } from 'lucide-react'

export function MeetingStatus({ m }: { m: Meeting }) {
  const T = useT()
  const map = {
    proposed: ['Waiting for chairman', 'संयोजकको स्वीकृति बाँकी', 'gold'],
    approved: ['Confirmed', 'पक्का भयो', ''],
    cancelled: ['Cancelled', 'रद्द', 'red'],
    held: ['Held', 'सम्पन्न', 'grey'],
  } as const
  const [en, np, c] = map[m.status]
  return <span className={`badge ${c}`}>{T(en, np)}</span>
}

export default function Meetings() {
  const T = useT()
  const { lang } = useApp()
  const roles = useRoles()
  const [rows, setRows] = useState<Meeting[]>([])
  useEffect(() => { supabase.from('meetings').select('*').order('starts_at', { ascending: false }).then(({ data }) => setRows((data as Meeting[]) ?? [])) }, [])
  const now = Date.now() - 3 * 3600e3
  const upcoming = rows.filter((m) => new Date(m.starts_at).getTime() >= now && m.status !== 'held').reverse()
  const past = rows.filter((m) => !upcoming.includes(m))

  const item = (m: Meeting) => (
    <Link key={m.id} to={`/meetings/${m.id}`} className="stack" style={{ color: 'inherit', gap: 2 }}>
      <div className="row between"><strong className="ellipsis">{m.title}</strong><MeetingStatus m={m} /></div>
      <div className="small"><CalendarDays className="i" size={16} aria-hidden="true" /> {formatDateTimeBS(m.starts_at, lang)}</div>
      <div className="small muted ellipsis"><MapPin className="i" size={16} aria-hidden="true" /> {m.location_text}</div>
      {m.minutes_status === 'submitted' && roles.isChairman && <span className="badge gold">{T('Minutes to approve', 'माइन्युट स्वीकृत गर्न बाँकी')}</span>}
    </Link>
  )

  return (
    <>
      <TopBar title={T('Meetings', 'बैठकहरू')} right={roles.canMeetings ? <Link to="/meetings/new">+ {T('New', 'नयाँ')}</Link> : null} />
      <div className="page">
        <div className="card stack">
          <h2>{T('Upcoming', 'आगामी')}</h2>
          {upcoming.length ? <div className="list">{upcoming.map(item)}</div> : <Empty>{T('No meeting scheduled.', 'कुनै बैठक तय भएको छैन।')}</Empty>}
        </div>
        {past.length > 0 && <div className="card stack"><h2>{T('Past meetings', 'पुराना बैठक')}</h2><div className="list">{past.map(item)}</div></div>}
      </div>
    </>
  )
}
