import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import type { Loan, LoanStatus } from '../lib/types'
import { BSDate, Empty, Field, LoanStatusBadge, Money, TopBar, useAction } from '../components/ui'

export default function Loans() {
  const T = useT()
  const { me } = useApp()
  const roles = useRoles()
  const [loans, setLoans] = useState<Loan[]>([])
  const [filter, setFilter] = useState<'action' | 'active' | 'all'>(roles.isOfficer ? 'action' : 'all')
  const [asking, setAsking] = useState(false)
  useEffect(() => { supabase.from('loans').select('*').order('requested_at', { ascending: false }).then(({ data }) => setLoans((data as Loan[]) ?? [])) }, [])

  const mine = loans.filter((l) => l.member_id === me!.id)
  const hasOpen = mine.some((l) => ['requested', 'treasurer_ok', 'approved', 'disbursed'].includes(l.status))
  const actionFor: LoanStatus[] = roles.isChairman ? ['requested', 'treasurer_ok', 'approved'] : roles.isTreasurer ? ['requested', 'approved'] : []
  const shown = loans.filter((l) => filter === 'all' ? true : filter === 'active' ? l.status === 'disbursed' : actionFor.includes(l.status))
  const guaranteed = loans.filter((l) => l.guarantor_id === me!.id && l.member_id !== me!.id && ['requested', 'treasurer_ok', 'approved', 'disbursed'].includes(l.status))

  return (
    <>
      <TopBar title={T('Loans', 'ऋण')} />
      <div className="page">
        {!hasOpen && !asking && <button className="btn gold block" onClick={() => setAsking(true)}>+ {T('Request a loan', 'ऋणको लागि अनुरोध')}</button>}
        {asking && <RequestForm onClose={() => setAsking(false)} />}
        {hasOpen && !roles.isOfficer && <div className="alert small">{T('You have a loan open. You can ask for a new one after it is repaid.', 'तपाईंको ऋण चालु छ। चुक्ता भएपछि मात्र नयाँ ऋण माग्न सकिन्छ।')}</div>}

        {guaranteed.length > 0 && (
          <div className="card stack">
            <h2>{T('Loans you guarantee', 'तपाईं जमानी बसेको ऋण')}</h2>
            <LoanList loans={guaranteed} />
          </div>
        )}

        {roles.isOfficer ? (
          <>
            <div className="seg">
              <button className={filter === 'action' ? 'on' : ''} onClick={() => setFilter('action')}>{T('Needs action', 'काम बाँकी')}</button>
              <button className={filter === 'active' ? 'on' : ''} onClick={() => setFilter('active')}>{T('Active', 'चालु')}</button>
              <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>{T('All', 'सबै')}</button>
            </div>
            <div className="card">{shown.length ? <LoanList loans={shown} showName /> : <Empty>{T('Nothing here.', 'केही छैन।')}</Empty>}</div>
          </>
        ) : (
          <div className="card stack">
            <h2>{T('My loans', 'मेरा ऋण')}</h2>
            {mine.length ? <LoanList loans={mine} /> : <Empty>{T('You have not taken a loan.', 'तपाईंले ऋण लिनुभएको छैन।')}</Empty>}
          </div>
        )}
      </div>
    </>
  )
}

function LoanList({ loans, showName }: { loans: Loan[]; showName?: boolean }) {
  const { members, lang } = useApp()
  return (
    <div className="list">
      {loans.map((l) => (
        <Link key={l.id} to={`/loans/${l.id}`} className="row" style={{ color: 'inherit' }}>
          <div className="grow">
            {showName && <strong className="ellipsis">{memberName(members, l.member_id, lang)}</strong>}
            <div className="muted small"><BSDate iso={l.disbursed_on ?? l.requested_at.slice(0, 10)} />{l.due_on && <> → <BSDate iso={l.due_on} /></>}</div>
          </div>
          <div className="right"><div><strong><Money n={l.amount} /></strong></div><LoanStatusBadge s={l.status} /></div>
        </Link>
      ))}
    </div>
  )
}

function RequestForm({ onClose }: { onClose: () => void }) {
  const T = useT()
  const nav = useNavigate()
  const { me, members, settings, lang } = useApp()
  const [amount, setAmount] = useState<number>(Number(settings?.loan_min ?? 10000))
  const [purpose, setPurpose] = useState('')
  const [guarantor, setGuarantor] = useState('')
  const { busy, error, run } = useAction()
  const s = settings!
  const interest = amount * Number(s.interest_pct_per_month) / 100 * s.loan_term_months
  const others = members.filter((m) => m.active && m.id !== me!.id)
  return (
    <form className="card form" onSubmit={(e) => { e.preventDefault(); run(async () => {
      const row = must(await supabase.from('loans').insert({
        member_id: me!.id, amount, purpose: purpose || null, guarantor_id: guarantor,
        interest_pct_per_month: s.interest_pct_per_month, penalty_pct_per_month: s.penalty_pct_per_month, term_months: s.loan_term_months,
      }).select('id').single())
      await notify('loan_requested', row.id)
      nav(`/loans/${row.id}`)
    }) }}>
      <h2>{T('Request a loan', 'ऋणको लागि अनुरोध')}</h2>
      <Field label={`${T('Amount', 'रकम')} (${Number(s.loan_min).toLocaleString('en-IN')} – ${Number(s.loan_max).toLocaleString('en-IN')})`}>
        <input type="number" inputMode="numeric" required min={s.loan_min} max={s.loan_max} step={1000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
      </Field>
      <Field label={T('Purpose', 'प्रयोजन')}><input value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
      <Field label={T('Guarantor (another member)', 'जमानी (अर्को सदस्य)')}>
        <select required value={guarantor} onChange={(e) => setGuarantor(e.target.value)}>
          <option value="">{T('Choose…', 'छान्नुहोस्…')}</option>
          {others.map((m) => <option key={m.id} value={m.id}>{(lang === 'np' && m.full_name_np) || m.full_name}</option>)}
        </select>
      </Field>
      <div className="alert small">
        {T('Interest', 'ब्याज')} {s.interest_pct_per_month}% {T('per month', 'प्रति महिना')} · {s.loan_term_months} {T('months', 'महिना')}<br />
        {T('If repaid on the due date you pay', 'म्यादमै तिर्दा जम्मा')} <strong><Money n={amount + interest} /></strong> ({T('interest', 'ब्याज')} <Money n={interest} />).
        {' '}{T('After the due date an extra', 'म्याद नाघेपछि थप')} {s.penalty_pct_per_month}% {T('a month penalty is added.', 'प्रति महिना हर्जाना लाग्छ।')}
      </div>
      <div className="muted small">{T('You will need a signed cheque with the amount filled in, a copy of your citizenship, and at least 2 witnesses when collecting the money.', 'रकम लिँदा रकम भरिएको हस्ताक्षरित चेक, नागरिकताको प्रतिलिपि र कम्तीमा २ जना साक्षी चाहिन्छ।')}</div>
      {error && <div className="error">{error}</div>}
      <div className="row"><button className="btn" disabled={busy}>{T('Send request', 'अनुरोध पठाउनुहोस्')}</button><button type="button" className="btn ghost" onClick={onClose}>{T('Cancel', 'रद्द')}</button></div>
    </form>
  )
}
