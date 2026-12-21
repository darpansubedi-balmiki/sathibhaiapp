import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { AttendanceStat } from '../lib/types'
import { useApp, useRoles, useT } from '../lib/app'
import { toNpDigits } from '../lib/bs'
import { MemberRow, TopBar } from '../components/ui'
import { CalendarCheck, Phone } from 'lucide-react'

export default function Members() {
  const T = useT()
  const { members, lang } = useApp()
  const { isChairman } = useRoles()
  const [q, setQ] = useState('')
  const [stats, setStats] = useState<AttendanceStat[]>([])
  useEffect(() => { supabase.rpc('attendance_stats').then(({ data }) => setStats((data as AttendanceStat[]) ?? [])) }, [])
  const n = (x: number) => (lang === 'np' ? toNpDigits(x) : String(x))
  const pending = members.filter((m) => !m.active)
  const active = members.filter((m) => m.active)
  const match = (s: string | null) => (s ?? '').toLowerCase().includes(q.toLowerCase())
  const shown = active.filter((m) => !q || match(m.full_name) || match(m.full_name_np) || match(m.phone))
  const order = { chairman: 0, treasurer: 1, secretary: 2, member: 3 } as const
  shown.sort((a, b) => order[a.role] - order[b.role] || a.full_name.localeCompare(b.full_name))

  return (
    <>
      <TopBar title={`${T('Members', 'सदस्यहरू')} (${lang === 'np' ? toNpDigits(active.length) : active.length})`} />
      <div className="page">
        {isChairman && pending.length > 0 && (
          <div className="card stack">
            <h2>{T('Waiting for your approval', 'तपाईंको स्वीकृति पर्खिरहेका')}</h2>
            <div className="list">{pending.map((m) => <MemberRow key={m.id} p={m} right={<span className="badge red">{T('Review', 'हेर्नुहोस्')}</span>} />)}</div>
          </div>
        )}
        <input placeholder={T('Search name or phone', 'नाम वा फोन खोज्नुहोस्')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="card">
          <div className="list">
            {shown.map((m) => (
              <MemberRow key={m.id} p={m} right={<>
                {(() => { const st = stats.find((x) => x.member_id === m.id); return st && st.held > 0 ? <span className="badge grey" title={T('Meetings attended', 'उपस्थित बैठक')}><CalendarCheck className="i" size={14} aria-hidden="true" /> {n(st.attended)}/{n(st.held)}</span> : null })()}
                {m.phone ? <a href={`tel:${m.phone}`} className="btn secondary sm" onClick={(e) => e.stopPropagation()} aria-label={T('Call', 'फोन')}><Phone className="i" size={18} aria-hidden="true" /></a> : null}
              </>} />
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
