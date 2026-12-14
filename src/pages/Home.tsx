import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useRoles, useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { adToBS, bsMonthName, formatDateTimeBS, monthlyDueDate, todayNepal, toNpDigits, daysBetween } from '../lib/bs'
import { loanState } from '../lib/loanCalc'
import { enablePush, isIOS, isStandalone, pushStatus, type PushStatus } from '../lib/push'
import { BSDate, Money, TopBar, useAction } from '../components/ui'
import type { Contribution, Loan, LoanPayment, Meeting, Notice, Summary } from '../lib/types'

export default function Home() {
  const T = useT()
  const { me, lang, settings } = useApp()
  const roles = useRoles()
  const [sum, setSum] = useState<Summary | null>(null)
  const [myPaid, setMyPaid] = useState<Contribution[]>([])
  const [loan, setLoan] = useState<{ loan: Loan; pays: LoanPayment[] } | null>(null)
  const [meeting, setMeeting] = useState<Meeting | null>(null)
  const [notices, setNotices] = useState<Notice[]>([])
  const [todo, setTodo] = useState<{ loans: number; meetings: number; minutes: number; members: number }>({ loans: 0, meetings: 0, minutes: 0, members: 0 })
  const [push, setPush] = useState<PushStatus | null>(null)
  const [share, setShare] = useState<{ mine: number; all: number; members: number } | null>(null)
  const pushAct = useAction()
  const today = todayNepal()
  const bsNow = adToBS(today)

  useEffect(() => {
    if (!me) return
    supabase.rpc('fund_summary').then(({ data }) => setSum(data as Summary))
    supabase.from('contributions').select('*').eq('member_id', me.id).then(({ data }) => setMyPaid((data as Contribution[]) ?? []))
    supabase.from('loans').select('*').eq('member_id', me.id).in('status', ['requested', 'treasurer_ok', 'approved', 'disbursed']).maybeSingle()
      .then(async ({ data }) => {
        if (!data) return setLoan(null)
        const { data: pays } = await supabase.from('loan_payments').select('*').eq('loan_id', data.id)
        setLoan({ loan: data as Loan, pays: (pays as LoanPayment[]) ?? [] })
      })
    supabase.from('meetings').select('*').eq('status', 'approved').gte('starts_at', new Date(Date.now() - 3 * 3600e3).toISOString())
      .order('starts_at').limit(1).maybeSingle().then(({ data }) => setMeeting(data as Meeting))
    supabase.from('notices').select('*').order('created_at', { ascending: false }).limit(3).then(({ data }) => setNotices((data as Notice[]) ?? []))
    pushStatus().then(setPush)
    supabase.rpc('my_contribution_share').then(({ data }) => setShare(data as any))
  }, [me])

  useEffect(() => {
    if (!roles.isOfficer) return
    ;(async () => {
      const loanStates = roles.isChairman ? ['treasurer_ok'] : roles.isTreasurer ? ['requested', 'approved'] : []
      const [l, m, mi, mem] = await Promise.all([
        loanStates.length ? supabase.from('loans').select('id', { count: 'exact', head: true }).in('status', loanStates) : Promise.resolve({ count: 0 }),
        roles.isChairman ? supabase.from('meetings').select('id', { count: 'exact', head: true }).eq('status', 'proposed') : Promise.resolve({ count: 0 }),
        roles.isChairman ? supabase.from('meetings').select('id', { count: 'exact', head: true }).eq('minutes_status', 'submitted') : Promise.resolve({ count: 0 }),
        roles.isChairman ? supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('active', false) : Promise.resolve({ count: 0 }),
      ])
      setTodo({ loans: l.count ?? 0, meetings: m.count ?? 0, minutes: mi.count ?? 0, members: mem.count ?? 0 })
    })()
  }, [roles.isOfficer, roles.isChairman, roles.isTreasurer])

  const collected = sum ? Number(sum.shares) + Number(sum.monthly) + Number(sum.late_fees) + Number(sum.interest_earned) + Number(sum.penalty_earned) + Number(sum.other_income) : 0
  const outstanding = sum ? Number(sum.lent_total) - Number(sum.principal_repaid) : 0
  const cash = sum ? collected + Number(sum.principal_repaid) - Number(sum.lent_total) - Number(sum.expenses) : 0
  const paidThisMonth = myPaid.some((c) => c.kind === 'monthly' && c.bs_year === bsNow.y && c.bs_month === bsNow.m)
  const hasShare = myPaid.some((c) => c.kind === 'share')
  const myTotal = myPaid.reduce((a, c) => a + Number(c.amount), 0)
  const dueDate = settings ? monthlyDueDate(bsNow.y, bsNow.m, settings.due_day_bs) : null
  const n = (x: number) => (lang === 'np' ? toNpDigits(x) : String(x))

  return (
    <>
      <TopBar title={T('Sathi Bhai Investment', 'साथी भाइ इन्भेष्टमेन्ट')} right={<Link to="/profile">{T('Profile', 'प्रोफाइल')}</Link>} />
      <div className="page">
        <div className="muted small">{T('Today', 'आज')}: <BSDate iso={today} /></div>

        <div className="card hero stack">
          <div className="muted small">{T('Total collected by the fund', 'कोषमा जम्मा भएको कुल रकम')}</div>
          <div className="big"><Money n={collected} /></div>
          <div className="row between small">
            <span className="muted">{T('Members', 'सदस्य')}: {n(sum?.members ?? 0)}</span>
            <span className="muted">{T('Interest earned', 'ब्याज आम्दानी')}: <Money n={Number(sum?.interest_earned ?? 0) + Number(sum?.penalty_earned ?? 0)} /></span>
          </div>
        </div>

        <div className="grid2">
          <div className="stat"><div className="label">{T('Cash available', 'हातमा रहेको रकम')}</div><div className="value"><Money n={cash} /></div></div>
          <div className="stat"><div className="label">{T('Lent out now', 'हाल ऋणमा')}</div><div className="value"><Money n={outstanding} /></div></div>
          <div className="stat"><div className="label">{T('Monthly savings', 'मासिक बचत')}</div><div className="value"><Money n={sum?.monthly} /></div></div>
          <div className="stat"><div className="label">{T('Share capital', 'शेयर पूँजी')}</div><div className="value"><Money n={sum?.shares} /></div></div>
        </div>

        {roles.isOfficer && (todo.loans + todo.meetings + todo.minutes + todo.members > 0) && (
          <div className="card stack">
            <h2>{T('Needs your action', 'तपाईंको काम बाँकी')}</h2>
            {todo.members > 0 && <Link to="/members" className="alert">👤 {n(todo.members)} {T('new member(s) waiting for approval', 'नयाँ सदस्य स्वीकृतिको प्रतीक्षामा')}</Link>}
            {todo.loans > 0 && <Link to="/loans" className="alert">💰 {n(todo.loans)} {T('loan(s) waiting for you', 'ऋण तपाईंको निर्णय पर्खिरहेको')}</Link>}
            {todo.meetings > 0 && <Link to="/meetings" className="alert">📅 {n(todo.meetings)} {T('meeting(s) to approve', 'बैठक स्वीकृत गर्न बाँकी')}</Link>}
            {todo.minutes > 0 && <Link to="/meetings" className="alert">📝 {n(todo.minutes)} {T('minutes to approve', 'माइन्युट स्वीकृत गर्न बाँकी')}</Link>}
          </div>
        )}

        <div className="card stack">
          <h2>{T('My savings', 'मेरो बचत')}</h2>
          <div className="row between"><span className="muted">{T('Total I have paid', 'मैले जम्मा गरेको')}</span><strong><Money n={myTotal} /></strong></div>
          {!hasShare && <div className="alert">{T('Share amount not recorded yet', 'शेयर रकम अझै जम्मा भएको छैन')} (<Money n={settings?.share_amount} />)</div>}
          {paidThisMonth
            ? <div className="alert green">✓ {bsMonthName(bsNow.m, lang)} {T('paid', 'को रकम बुझाइयो')}</div>
            : <div className="alert">{bsMonthName(bsNow.m, lang)}: <Money n={settings?.monthly_amount} /> {T('due by', 'बुझाउने अन्तिम दिन')} <BSDate iso={dueDate} />
                {settings?.late_fees_enabled && dueDate && daysBetween(dueDate, today) > 0 && <> · {T('late fee so far', 'हालसम्मको ढिलाइ शुल्क')} <Money n={daysBetween(dueDate, today) * settings.late_fee_per_day} /></>}
              </div>}
          <Link to="/contributions" className="btn ghost sm">{T('See my payments', 'मेरो भुक्तानी हेर्नुहोस्')} →</Link>
        </div>

        {settings && settings.profit_split !== 'undecided' && share && sum && (
          <div className="card stack">
            <h2>{T('My share of profit (estimate)', 'नाफामा मेरो हिस्सा (अनुमान)')}</h2>
            {(() => {
              const profit = Number(sum.interest_earned) + Number(sum.penalty_earned) + Number(sum.late_fees) + Number(sum.other_income) - Number(sum.expenses)
              const frac = settings.profit_split === 'equal' ? 1 / Math.max(1, share.members) : Number(share.mine) / Math.max(1, Number(share.all))
              return <div className="row between"><span className="muted">{T('Profit so far', 'हालसम्मको नाफा')} <Money n={profit} /> × {(frac * 100).toFixed(1)}%</span><strong><Money n={profit * frac} /></strong></div>
            })()}
          </div>
        )}

        {loan && <MyLoanCard loan={loan.loan} pays={loan.pays} today={today} />}

        <div className="card stack">
          <div className="row between"><h2>{T('Next meeting', 'अर्को बैठक')}</h2><Link to="/meetings" className="small">{T('All', 'सबै')} →</Link></div>
          {meeting ? (
            <Link to={`/meetings/${meeting.id}`} style={{ color: 'inherit' }} className="stack">
              <strong>{meeting.title}</strong>
              <div>🗓 {formatDateTimeBS(meeting.starts_at, lang)}</div>
              <div>📍 {meeting.location_text}</div>
            </Link>
          ) : <div className="muted">{T('No meeting scheduled yet.', 'अहिलेसम्म बैठक तय भएको छैन।')}</div>}
        </div>

        {notices.length > 0 && (
          <div className="card stack">
            <div className="row between"><h2>{T('Notices', 'सूचना')}</h2><Link to="/notices" className="small">{T('All', 'सबै')} →</Link></div>
            <div className="list">
              {notices.map((x) => <div key={x.id}><strong>{x.title}</strong><div className="muted small ellipsis">{x.body}</div></div>)}
            </div>
          </div>
        )}

        {push && push !== 'on' && (
          <div className="card stack">
            <h2>🔔 {T('Turn on notifications', 'सूचना (नोटिफिकेसन) खोल्नुहोस्')}</h2>
            {push === 'needs-install' || (isIOS() && !isStandalone()) ? (
              <p className="small">{T('On iPhone: tap the Share button, then "Add to Home Screen". Open the app from the home screen and come back here.', 'आइफोनमा: Share बटन थिचेर "Add to Home Screen" छान्नुहोस्। होम स्क्रिनबाट एप खोलेर यहाँ फर्कनुहोस्।')}</p>
            ) : push === 'denied' ? (
              <p className="small">{T('Notifications are blocked for this site. Allow them in your browser settings.', 'यो साइटको नोटिफिकेसन बन्द छ। ब्राउजर सेटिङमा गएर अनुमति दिनुहोस्।')}</p>
            ) : push === 'unsupported' ? (
              <p className="small">{T('This browser cannot receive notifications. Use Chrome on Android, or Safari on iPhone (iOS 16.4+) after adding to home screen.', 'यो ब्राउजरमा नोटिफिकेसन आउँदैन। एन्ड्रोइडमा Chrome, आइफोनमा होम स्क्रिनमा राखेर Safari प्रयोग गर्नुहोस्।')}</p>
            ) : (
              <>
                <p className="small muted">{T('Get meeting reminders, loan updates and notices on this phone.', 'बैठक, ऋण र सूचनाहरू यही फोनमा पाउनुहोस्।')}</p>
                <button className="btn gold" disabled={pushAct.busy} onClick={() => pushAct.run(async () => setPush(await enablePush(me!.id)))}>{T('Allow notifications', 'नोटिफिकेसन अनुमति दिनुहोस्')}</button>
                {pushAct.error && <div className="error">{pushAct.error}</div>}
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}

function MyLoanCard({ loan, pays, today }: { loan: Loan; pays: LoanPayment[]; today: string }) {
  const T = useT()
  const { lang } = useApp()
  const s = loanState(loan, pays, today)
  const n = (x: number) => (lang === 'np' ? toNpDigits(x) : String(x))
  const total = loan.disbursed_on && loan.due_on ? daysBetween(loan.disbursed_on, loan.due_on) : 0
  const used = loan.disbursed_on ? daysBetween(loan.disbursed_on, today) : 0
  return (
    <Link to={`/loans/${loan.id}`} className="card stack" style={{ color: 'inherit' }}>
      <div className="row between"><h2>{T('My loan', 'मेरो ऋण')}</h2><strong><Money n={loan.amount} /></strong></div>
      {loan.status !== 'disbursed' ? (
        <div className="alert">{T('Your request is being processed.', 'तपाईंको अनुरोध प्रक्रियामा छ।')}</div>
      ) : (
        <>
          <div className="progress"><div style={{ width: `${Math.min(100, (used / Math.max(1, total)) * 100)}%`, background: s.daysOverdue ? 'var(--red)' : undefined }} /></div>
          {s.daysOverdue > 0
            ? <div className="alert red">{T('Overdue by', 'म्याद नाघेको')} {n(s.daysOverdue)} {T('days. Penalty interest is being added.', 'दिन। हर्जाना ब्याज थपिँदैछ।')}</div>
            : <div className="small">{n(s.daysToDue ?? 0)} {T('days left · due', 'दिन बाँकी · अन्तिम मिति')} <BSDate iso={loan.due_on} /></div>}
          <div className="row between"><span className="muted">{T('To pay today', 'आज तिर्नुपर्ने')}</span><strong><Money n={s.totalDue} /></strong></div>
        </>
      )}
    </Link>
  )
}
