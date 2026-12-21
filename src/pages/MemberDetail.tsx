import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { roleName, useApp, useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import { bsMonthName, formatBS, toNpDigits } from '../lib/bs'
import type { AttendanceStat, Contribution, Loan, MemberPrivate, Role } from '../lib/types'
import { Avatar, BSDate, Field, LoanStatusBadge, Money, RoleBadge, TopBar, useAction } from '../components/ui'
import { MapPicker } from '../components/MapPicker'
import { DocUpload } from '../components/DocUpload'
import { ProfileForm } from '../components/ProfileForm'
import { BSDateInput } from '../components/BSDateInput'
import { House, Lock, Mail, Phone } from 'lucide-react'

export default function MemberDetail() {
  const { id } = useParams()
  const T = useT()
  const nav = useNavigate()
  const { members, me, lang, reload } = useApp()
  const roles = useRoles()
  const m = members.find((x) => x.id === id)
  const [priv, setPriv] = useState<MemberPrivate | null>(null)
  const [contribs, setContribs] = useState<Contribution[]>([])
  const [loans, setLoans] = useState<Loan[]>([])
  const [streak, setStreak] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [att, setAtt] = useState<AttendanceStat | null>(null)
  const act = useAction()
  const isSelf = me?.id === id
  const n = (x: number) => (lang === 'np' ? toNpDigits(x) : String(x))

  useEffect(() => {
    if (!id) return
    if (isSelf || roles.isChairman) supabase.from('member_private').select('*').eq('member_id', id).maybeSingle().then(({ data }) => setPriv(data as MemberPrivate))
    if (isSelf || roles.isOfficer) {
      supabase.from('contributions').select('*').eq('member_id', id).order('paid_on', { ascending: false }).then(({ data }) => setContribs((data as Contribution[]) ?? []))
      supabase.from('loans').select('*').eq('member_id', id).order('requested_at', { ascending: false }).then(({ data }) => setLoans((data as Loan[]) ?? []))
    }
    supabase.rpc('attendance_stats').then(({ data }) => setAtt((data as AttendanceStat[] | null)?.find((r) => r.member_id === id) ?? null))
    if (roles.isOfficer) supabase.rpc('absence_streaks').then(({ data }) => setStreak((data as any[])?.find((r) => r.member_id === id)?.streak ?? 0))
  }, [id, isSelf, roles.isChairman, roles.isOfficer])

  if (!m) return <><TopBar title="" back /><div className="page"><div className="card">{T('Member not found.', 'सदस्य भेटिएन।')}</div></div></>

  const update = (patch: Record<string, any>) => act.run(async () => {
    must(await supabase.from('profiles').update(patch).eq('id', m.id))
    if (patch.active === true) await notify('member_activated', m.id)
    await reload()
  })

  if (editing) {
    return <><TopBar title={T('Edit member', 'सदस्य सम्पादन')} back right={<button onClick={() => setEditing(false)}>{T('Close', 'बन्द')}</button>} />
      <div className="page"><ProfileForm member={m} onDone={() => setEditing(false)} /></div></>
  }

  return (
    <>
      <TopBar title={(lang === 'np' && m.full_name_np) || m.full_name} back
        right={isSelf ? <Link to="/profile">{T('Edit', 'सम्पादन')}</Link> : roles.isChairman ? <button onClick={() => setEditing(true)}>{T('Edit', 'सम्पादन')}</button> : null} />
      <div className="page">
        <div className="card stack center">
          <div style={{ display: 'grid', placeItems: 'center' }}><Avatar p={m} size="lg" /></div>
          <h1>{m.full_name}</h1>
          {m.full_name_np && <div className="muted">{m.full_name_np}</div>}
          <div className="row" style={{ justifyContent: 'center' }}><RoleBadge p={m} />{!m.active && <span className="badge red">{T('Not approved yet', 'स्वीकृत भएको छैन')}</span>}</div>
          <div className="row" style={{ justifyContent: 'center' }}>
            {m.phone && <a className="btn secondary sm" href={`tel:${m.phone}`}><Phone className="i" size={18} aria-hidden="true" /> {m.phone}</a>}
            {m.email && <a className="btn ghost sm" href={`mailto:${m.email}`} aria-label="Email"><Mail className="i" size={18} aria-hidden="true" /></a>}
          </div>
        </div>

        {roles.isChairman && !isSelf && (
          <div className="card form">
            <h2>{T('Chairman controls', 'संयोजकका नियन्त्रण')}</h2>
            {!m.active
              ? <button className="btn gold" disabled={act.busy} onClick={() => update({ active: true })}>✓ {T('Approve this member', 'यो सदस्य स्वीकृत गर्नुहोस्')}</button>
              : <button className="btn danger sm" disabled={act.busy} onClick={() => confirm(T('Deactivate this member? They will lose access.', 'यो सदस्यलाई निष्क्रिय गर्ने? पहुँच हट्नेछ।')) && update({ active: false })}>{T('Deactivate', 'निष्क्रिय गर्नुहोस्')}</button>}
            <Field label={T('Role', 'पद')}>
              <select value={m.role} disabled={act.busy} onChange={(e) => update({ role: e.target.value as Role })}>
                {(['member', 'treasurer', 'secretary', 'chairman'] as Role[]).map((r) => <option key={r} value={r}>{roleName(r, lang)}</option>)}
              </select>
            </Field>
            <Field label={T('Joined on (BS)', 'सदस्य भएको मिति (वि.सं.)')}><BSDateInput value={m.joined_on} onChange={(v) => update({ joined_on: v })} minYear={2075} /></Field>
            {!m.active && <button className="btn ghost sm" onClick={() => confirm(T('Delete this sign-up?', 'यो खाता हटाउने?')) && act.run(async () => { must(await supabase.from('profiles').delete().eq('id', m.id)); await reload(); nav('/members') })}>{T('Delete sign-up', 'खाता हटाउनुहोस्')}</button>}
            {act.error && <div className="error">{act.error}</div>}
          </div>
        )}

        <div className="card">
          <div className="list">
            <Row k={T('Joined', 'सदस्य भएको')} v={formatBS(m.joined_on, lang)} />
            <Row k={T("Father's / spouse's name", 'बुबा / पति वा पत्नी')} v={m.father_or_spouse_name} />
            <Row k={T('Occupation', 'पेशा')} v={m.occupation} />
            <Row k={T('Permanent address', 'स्थायी ठेगाना')} v={m.permanent_address} />
            <Row k={T('Current address', 'हालको ठेगाना')} v={m.current_address} />
            <Row k={T('Emergency contact', 'आपत्कालीन सम्पर्क')} v={[m.emergency_contact_name, m.emergency_contact_phone].filter(Boolean).join(' · ')} />
            <Row k={T('Meetings attended', 'उपस्थित बैठक')} v={att && att.held > 0 ? <>{n(att.attended)} / {n(att.held)}{att.informed > 0 && <span className="muted small"> · {n(att.informed)} {T('excused', 'सूचित अनुपस्थित')}</span>}{att.missed > 0 && <span className="badge red" style={{ marginLeft: 4 }}>{n(att.missed)} {T('missed', 'अनुपस्थित')}</span>}</> : T('No meetings yet', 'अझै बैठक भएको छैन')} />
            {roles.isOfficer && streak !== null && (
              <Row k={T('Meetings missed in a row', 'लगातार अनुपस्थित बैठक')} v={<span className={`badge ${streak >= 3 ? 'red' : streak > 0 ? 'gold' : ''}`}>{n(streak)}</span>} />
            )}
          </div>
        </div>

        {m.home_lat != null && m.home_lng != null && (
          <div className="card stack">
            <h2><House className="i" size={20} aria-hidden="true" /> {T('Home', 'घर')}</h2>
            <MapPicker value={{ lat: m.home_lat, lng: m.home_lng }} editable={false} />
            {m.home_saved_at && <div className="muted small">{T('Pinned on', 'पिन गरिएको')} {formatBS(m.home_saved_at.slice(0, 10), lang)}</div>}
          </div>
        )}

        {priv && (
          <div className="card stack">
            <h2><Lock className="i" size={20} aria-hidden="true" /> {T('Private details', 'गोप्य विवरण')}</h2>
            <div className="muted small">{T('Visible only to this member and the chairman.', 'यो सदस्य र संयोजकले मात्र देख्न सक्छन्।')}</div>
            <div className="list">
              <Row k={T('Date of birth', 'जन्म मिति')} v={formatBS(priv.date_of_birth, lang)} />
              <Row k={T('Citizenship', 'नागरिकता')} v={[priv.citizenship_no, priv.citizenship_district].filter(Boolean).join(' / ')} />
              <Row k="NID" v={priv.nid_no} />
              <Row k={T('Nominee', 'हकवाला')} v={[priv.nominee_name, priv.nominee_relation, priv.nominee_phone].filter(Boolean).join(' · ')} />
              <Row k={T('Bank', 'बैंक')} v={[priv.bank_name, priv.bank_branch, priv.bank_account_no].filter(Boolean).join(' · ')} />
            </div>
            <div className="grid2">
              <DocUpload memberId={m.id} label={T('Citizenship front', 'नागरिकता अगाडि')} path={priv.citizenship_front_path} editable={false} onSaved={async () => {}} />
              <DocUpload memberId={m.id} label={T('Citizenship back', 'नागरिकता पछाडि')} path={priv.citizenship_back_path} editable={false} onSaved={async () => {}} />
            </div>
            <DocUpload memberId={m.id} label="NID" path={priv.nid_path} editable={false} onSaved={async () => {}} />
          </div>
        )}

        {(isSelf || roles.isOfficer) && (
          <div className="card stack">
            <h2>{T('Payments', 'भुक्तानी')}</h2>
            <div className="row between"><span className="muted">{T('Total paid', 'जम्मा')}</span><strong><Money n={contribs.reduce((a, c) => a + Number(c.amount), 0)} /></strong></div>
            <div className="list small">
              {contribs.slice(0, 12).map((c) => (
                <div key={c.id} className="row between">
                  <span>{c.kind === 'share' ? T('Share', 'शेयर') : `${bsMonthName(c.bs_month!, lang)} ${lang === 'np' ? toNpDigits(c.bs_year!) : c.bs_year}`}</span>
                  <span className="muted"><BSDate iso={c.paid_on} /></span>
                  <span><Money n={c.amount} />{Number(c.late_fee) > 0 && <span className="badge red" style={{ marginLeft: 4 }}>+<Money n={c.late_fee} /></span>}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {(isSelf || roles.isOfficer) && loans.length > 0 && (
          <div className="card stack">
            <h2>{T('Loans', 'ऋण')}</h2>
            <div className="list">
              {loans.map((l) => (
                <Link key={l.id} to={`/loans/${l.id}`} className="row between" style={{ color: 'inherit' }}>
                  <span><Money n={l.amount} /></span><BSDate iso={l.disbursed_on ?? l.requested_at.slice(0, 10)} /><LoanStatusBadge s={l.status} />
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="row between" style={{ alignItems: 'flex-start' }}><span className="muted small">{k}</span><span className="right">{v || '–'}</span></div>
}
