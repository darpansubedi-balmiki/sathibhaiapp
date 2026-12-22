import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp, useRoles, useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { formatDateTimeBS, todayNepal, toNpDigits, daysBetween } from '../lib/bs'
import { loanState } from '../lib/loanCalc'
import { enablePush, isIOS, isStandalone, pushStatus, type PushStatus } from '../lib/push'
import { BSDate, Money, TopBar, useAction } from '../components/ui'
import { PayCard } from '../components/PayCard'
import { useTodo } from '../lib/todo'
import { Bell, CalendarDays, FileCheck2, HandCoins, MapPin, PenLine, ReceiptText, UserPlus } from 'lucide-react'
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
  const todo = useTodo()
  const [push, setPush] = useState<PushStatus | null>(null)
  const [share, setShare] = useState<{ mine: number; all: number; members: number } | null>(null)
  const pushAct = useAction()
  const today = todayNepal()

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


  const collected = sum ? Number(sum.shares) + Number(sum.monthly) + Number(sum.late_fees) + Number(sum.interest_earned) + Number(sum.penalty_earned) + Number(sum.other_income) + Number(sum.fines ?? 0) : 0
  const outstanding = sum ? Number(sum.lent_total) - Number(sum.principal_repaid) : 0
  const cash = sum ? collected + Number(sum.principal_repaid) - Number(sum.lent_total) - Number(sum.expenses) : 0
  const n = (x: number) => (lang === 'np' ? toNpDigits(x) : String(x))

  return (
    <>
      <TopBar title={T('Sathi Bhai Investment', 'साथी भाइ इन्भेष्टमेन्ट')} right={<Link to="/profile">{T('Profile', 'प्रोफाइल')}</Link>} />
      <div className="page">
        <div className="muted small">{T('Today', 'आज')}: <BSDate iso={today} /></div>
        {push && push !== 'on' && (
          <div className="card stack" style={{ borderLeft: '4px solid var(--gold)' }}>
            <h2><Bell className="i" size={20} aria-hidden="true" /> {T('Turn on notifications', 'सूचना (नोटिफिकेसन) खोल्नुहोस्')}</h2>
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

        <PayCard myPaid={myPaid} />

        {(todo.loans + todo.meetings + todo.minutes + todo.members + todo.receipts + todo.rsvp + todo.witness > 0) && (
          <div className="card stack">
            <h2>{T('Needs your action', 'तपाईंको काम बाँकी')}</h2>
            {todo.members > 0 && <Link to="/members" className="alert"><UserPlus className="i" size={18} aria-hidden="true" /> {n(todo.members)} {T(todo.members === 1 ? 'new member waiting for approval' : 'new members waiting for approval', 'नयाँ सदस्य स्वीकृतिको प्रतीक्षामा')}</Link>}
            {todo.loans > 0 && <Link to="/loans" className="alert"><HandCoins className="i" size={18} aria-hidden="true" /> {n(todo.loans)} {T(todo.loans === 1 ? 'loan waiting for you' : 'loans waiting for you', 'ऋण तपाईंको निर्णय पर्खिरहेको')}</Link>}
            {todo.meetings > 0 && <Link to="/meetings" className="alert"><CalendarDays className="i" size={18} aria-hidden="true" /> {n(todo.meetings)} {T(todo.meetings === 1 ? 'meeting to approve' : 'meetings to approve', 'बैठक स्वीकृत गर्न बाँकी')}</Link>}
            {todo.witness > 0 && <Link to="/loans" className="alert"><PenLine className="i" size={18} aria-hidden="true" /> {T(todo.witness === 1 ? 'A member asked you to sign as a loan witness' : `${todo.witness} loan requests need your witness signature`, 'ऋण अनुरोधमा साक्षीको हस्ताक्षर गर्नुहोस्')}</Link>}
            {todo.rsvp > 0 && <Link to="/meetings" className="alert"><CalendarDays className="i" size={18} aria-hidden="true" /> {T(todo.rsvp === 1 ? 'Say if you will attend the next meeting' : `Say if you will attend ${todo.rsvp} meetings`, 'बैठकमा आउनुहुन्छ कि हुँदैन, जानकारी दिनुहोस्')}</Link>}
            {todo.receipts > 0 && <Link to="/contributions" className="alert"><ReceiptText className="i" size={18} aria-hidden="true" /> {n(todo.receipts)} {T(todo.receipts === 1 ? 'payment receipt to check' : 'payment receipts to check', 'भुक्तानी रसिद जाँच गर्न बाँकी')}</Link>}
            {todo.minutes > 0 && <Link to="/meetings" className="alert"><FileCheck2 className="i" size={18} aria-hidden="true" /> {n(todo.minutes)} {T('minutes to approve', 'माइन्युट स्वीकृत गर्न बाँकी')}</Link>}
          </div>
        )}


        <div className="card hero stack">
          <div className="muted small">{T('Total collected by the fund', 'कोषमा जम्मा भएको कुल रकम')}</div>
          <div className="big"><Money n={collected} /></div>
          <div className="row between small">
            <span className="muted">{T('Members', 'सदस्य')}: {n(sum?.members ?? 0)}</span>
            <span className="muted">{T('Interest earned', 'ब्याज आम्दानी')}: <Money n={Number(sum?.interest_earned ?? 0) + Number(sum?.penalty_earned ?? 0)} /></span>
          </div>
          {roles.canMoney && <Link to="/report" className="small" style={{ color: '#fff', textDecoration: 'underline' }}>{T('Full fund report', 'पूरा कोष प्रतिवेदन')} →</Link>}
        </div>

        <div className="grid2">
          <div className="stat"><div className="label">{T('Cash available', 'हातमा रहेको रकम')}</div><div className="value"><Money n={cash} /></div></div>
          <div className="stat"><div className="label">{T('Lent out now', 'हाल ऋणमा')}</div><div className="value"><Money n={outstanding} /></div></div>
          <div className="stat"><div className="label">{T('Monthly savings', 'मासिक बचत')}</div><div className="value"><Money n={sum?.monthly} /></div></div>
          <div className="stat"><div className="label">{T('Share capital', 'शेयर पूँजी')}</div><div className="value"><Money n={sum?.shares} /></div></div>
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
              <div><CalendarDays className="i" size={18} aria-hidden="true" /> {formatDateTimeBS(meeting.starts_at, lang)}</div>
              <div><MapPin className="i" size={18} aria-hidden="true" /> {meeting.location_text}</div>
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
