import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import { formatDateTimeBS, toNpDigits } from '../lib/bs'
import type { Meeting } from '../lib/types'
import { Avatar, Loading, TopBar, useAction } from '../components/ui'
import { MapPicker } from '../components/MapPicker'
import { MeetingStatus } from './Meetings'

type Att = { member_id: string; status: 'present' | 'absent' | 'absent_informed' }

export default function MeetingDetail() {
  const { id } = useParams()
  const T = useT()
  const { me, members, lang } = useApp()
  const roles = useRoles()
  const [m, setM] = useState<Meeting | null>(null)
  const [att, setAtt] = useState<Att[]>([])
  const [minutes, setMinutes] = useState('')
  const act = useAction()
  const load = async () => {
    const { data } = await supabase.from('meetings').select('*').eq('id', id).maybeSingle()
    setM(data as Meeting); setMinutes((data as Meeting)?.minutes ?? '')
    const { data: a } = await supabase.from('attendance').select('member_id,status').eq('meeting_id', id)
    setAtt((a as Att[]) ?? [])
  }
  useEffect(() => { load() }, [id])
  if (!m) return <><TopBar title="" back /><Loading /></>

  const started = new Date(m.starts_at).getTime() <= Date.now()
  const active = members.filter((x) => x.active)
  const present = att.filter((a) => a.status === 'present').length
  const quorum = Math.floor(active.length / 2) + 1
  const n = (x: number) => (lang === 'np' ? toNpDigits(x) : String(x))
  const update = (patch: Partial<Meeting>, event?: string) => act.run(async () => {
    must(await supabase.from('meetings').update(patch).eq('id', m.id))
    if (event) await notify(event, m.id)
    await load()
  })
  const mark = (memberId: string, status: Att['status']) => act.run(async () => {
    must(await supabase.from('attendance').upsert({ meeting_id: m.id, member_id: memberId, status }))
    setAtt([...att.filter((a) => a.member_id !== memberId), { member_id: memberId, status }])
  })
  const myAtt = att.find((a) => a.member_id === me!.id)
  const showMinutes = m.minutes_status === 'approved' || roles.canMeetings

  return (
    <>
      <TopBar title={m.title} back right={roles.canMeetings && m.status !== 'held' && m.status !== 'cancelled' ? <Link to={`/meetings/${m.id}/edit`}>{T('Edit', 'सम्पादन')}</Link> : null} />
      <div className="page">
        <div className="card stack">
          <div className="row between"><h2 style={{ margin: 0 }}>{m.title}</h2><MeetingStatus m={m} /></div>
          <div>🗓 {formatDateTimeBS(m.starts_at, lang)}</div>
          <div>📍 {m.location_text}</div>
          {m.agenda && <div className="pre small"><span className="muted">{T('Agenda', 'छलफलका विषय')}:</span>{'\n'}{m.agenda}</div>}
          <div className="muted small">{T('Set by', 'तय गर्ने')}: {memberName(members, m.created_by, lang)}{m.approved_by && <> · {T('approved by', 'स्वीकृत')}: {memberName(members, m.approved_by, lang)}</>}</div>
        </div>
        {m.location_lat != null && m.location_lng != null && <MapPicker value={{ lat: m.location_lat, lng: m.location_lng }} editable={false} />}

        {roles.isChairman && m.status === 'proposed' && (
          <div className="card stack">
            <h2>{T('Approve date and place?', 'मिति र स्थान स्वीकृत गर्ने?')}</h2>
            <div className="row">
              <button className="btn" disabled={act.busy} onClick={() => update({ status: 'approved' }, 'meeting_approved')}>✓ {T('Approve & notify all', 'स्वीकृत गरी सबैलाई सूचना')}</button>
              <Link className="btn secondary" to={`/meetings/${m.id}/edit`}>{T('Change', 'परिवर्तन')}</Link>
            </div>
          </div>
        )}
        {roles.isChairman && m.status === 'approved' && !started && (
          <button className="btn danger" disabled={act.busy} onClick={() => confirm(T('Cancel this meeting and tell everyone?', 'यो बैठक रद्द गरी सबैलाई जानकारी दिने?')) && update({ status: 'cancelled' }, 'meeting_cancelled')}>{T('Cancel meeting', 'बैठक रद्द गर्नुहोस्')}</button>
        )}

        {started && m.status !== 'cancelled' && (roles.canMeetings || myAtt) && (
          <div className="card stack">
            <div className="row between">
              <h2>{T('Attendance', 'उपस्थिति')}</h2>
              <span className={`badge ${present >= quorum ? '' : 'red'}`}>{n(present)}/{n(active.length)} · {T('quorum', 'गणपूरक')} {n(quorum)}</span>
            </div>
            {roles.canMeetings ? (
              <>
                <div className="list">
                  {active.map((p) => {
                    const s = att.find((a) => a.member_id === p.id)?.status
                    return (
                      <div key={p.id} className="row">
                        <Avatar p={p} />
                        <div className="grow ellipsis">{(lang === 'np' && p.full_name_np) || p.full_name}</div>
                        <div className="seg" style={{ width: 190 }}>
                          <button className={s === 'present' ? 'on' : ''} onClick={() => mark(p.id, 'present')}>✓</button>
                          <button className={s === 'absent_informed' ? 'on' : ''} onClick={() => mark(p.id, 'absent_informed')} title={T('Absent with notice', 'सूचना दिई अनुपस्थित')}>{T('Informed', 'सूचित')}</button>
                          <button className={s === 'absent' ? 'on' : ''} onClick={() => mark(p.id, 'absent')}>✗</button>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {m.status !== 'held' && <button className="btn secondary" disabled={act.busy} onClick={() => update({ status: 'held' })}>{T('Mark meeting as held', 'बैठक सम्पन्न भयो')}</button>}
              </>
            ) : (
              <div>{T('You were marked', 'तपाईंको उपस्थिति')}: <strong>{myAtt?.status === 'present' ? T('Present', 'उपस्थित') : myAtt?.status === 'absent_informed' ? T('Absent (informed)', 'सूचना दिई अनुपस्थित') : T('Absent', 'अनुपस्थित')}</strong></div>
            )}
          </div>
        )}

        {started && showMinutes && m.status !== 'cancelled' && (
          <div className="card stack">
            <div className="row between"><h2>{T('Minutes', 'माइन्युट (निर्णय)')}</h2>
              {m.minutes_status !== 'none' && <span className={`badge ${m.minutes_status === 'approved' ? '' : 'gold'}`}>{m.minutes_status === 'approved' ? T('Approved', 'स्वीकृत') : m.minutes_status === 'submitted' ? T('Waiting for chairman', 'संयोजकको स्वीकृति बाँकी') : T('Draft', 'मस्यौदा')}</span>}
            </div>
            {roles.canMeetings && m.minutes_status !== 'approved' ? (
              <>
                <textarea style={{ minHeight: 200 }} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder={T('Decisions taken in the meeting…', 'बैठकमा भएका निर्णयहरू…')} />
                <div className="row wrap">
                  <button className="btn secondary" disabled={act.busy} onClick={() => update({ minutes, minutes_status: 'draft' })}>{T('Save draft', 'मस्यौदा सेभ')}</button>
                  {!roles.isChairman && <button className="btn" disabled={act.busy || !minutes.trim()} onClick={() => update({ minutes, minutes_status: 'submitted' }, 'minutes_submitted')}>{T('Send to chairman', 'संयोजकलाई पठाउनुहोस्')}</button>}
                  {roles.isChairman && <button className="btn" disabled={act.busy || !minutes.trim()} onClick={() => update({ minutes, minutes_status: 'approved' }, 'minutes_approved')}>✓ {T('Approve minutes', 'माइन्युट स्वीकृत')}</button>}
                </div>
              </>
            ) : <div className="pre">{m.minutes || '–'}</div>}
          </div>
        )}
        {act.error && <div className="error">{act.error}</div>}
      </div>
    </>
  )
}
