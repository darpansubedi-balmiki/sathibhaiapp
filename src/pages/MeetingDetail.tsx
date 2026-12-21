import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import { formatDateTimeBS, toNpDigits } from '../lib/bs'
import type { Meeting, Rsvp } from '../lib/types'
import { Avatar, Field, Loading, Money, TopBar, useAction } from '../components/ui'
import { MapPicker } from '../components/MapPicker'
import { MeetingStatus } from './Meetings'
import { CalendarDays, MapPin } from 'lucide-react'

type Att = { member_id: string; status: 'present' | 'absent' | 'absent_informed' }

export default function MeetingDetail() {
  const { id } = useParams()
  const T = useT()
  const { me, members, lang, settings } = useApp()
  const roles = useRoles()
  const [m, setM] = useState<Meeting | null>(null)
  const [att, setAtt] = useState<Att[]>([])
  const [minutes, setMinutes] = useState('')
  const [rsvps, setRsvps] = useState<Rsvp[]>([])
  const [reason, setReason] = useState('')
  const [askNo, setAskNo] = useState(false)
  const act = useAction()
  const load = async () => {
    const { data } = await supabase.from('meetings').select('*').eq('id', id).maybeSingle()
    setM(data as Meeting); setMinutes((cur) => cur || ((data as Meeting)?.minutes ?? ''))
    const { data: a } = await supabase.from('attendance').select('member_id,status').eq('meeting_id', id)
    setAtt((a as Att[]) ?? [])
    const { data: r } = await supabase.from('meeting_rsvp').select('*').eq('meeting_id', id)
    setRsvps((r as Rsvp[]) ?? [])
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
    await load()  // the database may turn "absent" into "informed" if they replied beforehand
  })
  const myAtt = att.find((a) => a.member_id === me!.id)
  const myRsvp = rsvps.find((r) => r.member_id === me!.id)
  const rsvpOf = (mid: string) => rsvps.find((r) => r.member_id === mid)
  const yes = rsvps.filter((r) => r.response === 'yes'), no = rsvps.filter((r) => r.response === 'no')
  const fine = Number(settings?.meeting_absence_fine ?? 0)
  const reply = (response: 'yes' | 'no') => act.run(async () => {
    must(await supabase.from('meeting_rsvp').upsert({ meeting_id: m.id, member_id: me!.id, response, reason: response === 'no' ? reason || null : null }))
    if (response === 'no') await notify('rsvp_no', m.id)
    setAskNo(false); await load()
  })
  const nameList = (list: Rsvp[]) => list.map((r) => memberName(members, r.member_id, lang)).join(', ')
  const showMinutes = m.minutes_status === 'approved' || roles.canMeetings

  return (
    <>
      <TopBar title={m.title} back right={roles.canMeetings && m.status !== 'held' && m.status !== 'cancelled' ? <Link to={`/meetings/${m.id}/edit`}>{T('Edit', 'सम्पादन')}</Link> : null} />
      <div className="page">
        <div className="card stack">
          <div className="row between"><h2 style={{ margin: 0 }}>{m.title}</h2><MeetingStatus m={m} /></div>
          <div><CalendarDays className="i" size={18} aria-hidden="true" /> {formatDateTimeBS(m.starts_at, lang)}</div>
          <div><MapPin className="i" size={18} aria-hidden="true" /> {m.location_text}</div>
          {m.agenda && <div className="pre small"><span className="muted">{T('Agenda', 'छलफलका विषय')}:</span>{'\n'}{m.agenda}</div>}
          <div className="muted small">{T('Set by', 'तय गर्ने')}: {memberName(members, m.created_by, lang)}{m.approved_by && <> · {T('approved by', 'स्वीकृत')}: {memberName(members, m.approved_by, lang)}</>}</div>
        </div>
        {m.location_lat != null && m.location_lng != null && <MapPicker value={{ lat: m.location_lat, lng: m.location_lng }} editable={false} />}


        {!started && ['proposed', 'approved'].includes(m.status) && (
          <div className="card stack">
            <h2>{T('Will you attend?', 'तपाईं आउनुहुन्छ?')}</h2>
            {myRsvp && !askNo && (
              <div className={`alert ${myRsvp.response === 'yes' ? 'green' : ''}`}>
                {myRsvp.response === 'yes' ? T("✓ You said you'll attend.", '✓ तपाईं आउने भन्नुभयो।') : <>{T("You said you can't attend.", 'तपाईं आउन नसक्ने भन्नुभयो।')}{myRsvp.reason ? ` (${myRsvp.reason})` : ''}</>}
              </div>
            )}
            {askNo ? (
              <div className="form">
                <Field label={T('Reason (optional)', 'कारण (ऐच्छिक)')}><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <div className="row"><button className="btn" disabled={act.busy} onClick={() => reply('no')}>{T('Send', 'पठाउनुहोस्')}</button><button className="btn ghost" onClick={() => setAskNo(false)}>{T('Back', 'फिर्ता')}</button></div>
              </div>
            ) : (
              <div className="row">
                <button className={`btn ${myRsvp?.response === 'yes' ? '' : 'secondary'}`} disabled={act.busy} onClick={() => reply('yes')}>✓ {T("I'll attend", 'आउँछु')}</button>
                <button className={`btn ${myRsvp?.response === 'no' ? 'danger' : 'secondary'}`} disabled={act.busy} onClick={() => setAskNo(true)}>{T("Can't attend", 'आउन सक्दिनँ')}</button>
              </div>
            )}
            {fine > 0 && <div className="muted small">{T('If you miss the meeting without telling the group here first, the fine is', 'यहाँ पहिले जानकारी नदिई बैठकमा नआएमा जरिवाना')} <Money n={fine} />.</div>}
            <div className="small">✓ {yes.length} {T('coming', 'आउने')} · ✗ {no.length} {T('not coming', 'नआउने')} · {Math.max(0, active.length - rsvps.length)} {T('no reply', 'जवाफ बाँकी')}</div>
            {yes.length > 0 && <div className="muted small">{T('Coming', 'आउने')}: {nameList(yes)}</div>}
            {no.length > 0 && <div className="muted small">{T('Not coming', 'नआउने')}: {nameList(no)}</div>}
          </div>
        )}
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
                        <div className="grow">
                          <div className="ellipsis">{(lang === 'np' && p.full_name_np) || p.full_name}</div>
                          <div className="muted small ellipsis">
                            {rsvpOf(p.id)?.response === 'no' ? <>✗ {T('said not coming', 'नआउने भनेका')}{rsvpOf(p.id)?.reason ? `: ${rsvpOf(p.id)?.reason}` : ''}</> : rsvpOf(p.id)?.response === 'yes' ? T('said coming', 'आउने भनेका') : T('no reply', 'जवाफ दिएनन्')}
                            {s === 'absent' && fine > 0 && <span className="badge red" style={{ marginLeft: 4 }}>{T('fine', 'जरिवाना')} <Money n={fine} /></span>}
                          </div>
                        </div>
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
