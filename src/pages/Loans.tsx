import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { must, notify, shrinkImage, supabase } from '../lib/supabase'
import { SignaturePad } from '../components/SignaturePad'
import { Camera, History, PenLine } from 'lucide-react'
import type { Loan, LoanStatus, LoanWitness } from '../lib/types'
import { loanReadiness } from '../lib/loanReady'
import { BSDate, Empty, Field, LoanStatusBadge, Money, TopBar, useAction } from '../components/ui'

export default function Loans() {
  const T = useT()
  const { me } = useApp()
  const roles = useRoles()
  const [loans, setLoans] = useState<Loan[]>([])
  const [filter, setFilter] = useState<'action' | 'active' | 'all'>(roles.isOfficer ? 'action' : 'all')
  const [asking, setAsking] = useState(false)
  const [wits, setWits] = useState<LoanWitness[]>([])
  const { settings } = useApp()
  useEffect(() => {
    supabase.from('loans').select('*').order('requested_at', { ascending: false }).then(({ data }) => setLoans((data as Loan[]) ?? []))
    supabase.from('loan_witnesses').select('loan_id, member_id, status').then(({ data }) => setWits((data as LoanWitness[]) ?? []))
  }, [])
  const ready = (l: Loan) => loanReadiness(l, wits.filter((w) => w.loan_id === l.id), settings?.min_witnesses ?? 2).ready
  const toWitness = loans.filter((l) => l.status === 'requested' && wits.some((w) => w.loan_id === l.id && w.member_id === me!.id && w.status === 'pending'))

  const mine = loans.filter((l) => l.member_id === me!.id)
  const hasOpen = mine.some((l) => ['requested', 'treasurer_ok', 'approved', 'disbursed'].includes(l.status))
  const actionFor: LoanStatus[] = roles.isChairman ? ['requested', 'treasurer_ok', 'approved'] : roles.isTreasurer ? ['requested', 'approved'] : []
  const shown = loans.filter((l) => filter === 'all' ? true : filter === 'active' ? l.status === 'disbursed' : actionFor.includes(l.status) && (l.status !== 'requested' || ready(l)))
  const guaranteed = loans.filter((l) => l.guarantor_id === me!.id && l.member_id !== me!.id && ['requested', 'treasurer_ok', 'approved', 'disbursed'].includes(l.status))

  return (
    <>
      <TopBar title={T('Loans', 'ऋण')} />
      <div className="page">
        {!hasOpen && !asking && <button className="btn gold block" onClick={() => setAsking(true)}>+ {T('Request a loan', 'ऋणको लागि अनुरोध')}</button>}
        {asking && <RequestForm onClose={() => setAsking(false)} />}
        {roles.canMoney && <Link to="/loans/past/new" className="btn secondary sm" style={{ justifySelf: 'start' }}><History className="i" size={16} aria-hidden="true" /> {T('Add a past loan (before the app)', 'पुरानो ऋण थप्नुहोस् (एपअघिको)')}</Link>}
        {hasOpen && !roles.isOfficer && <div className="alert small">{T('You have a loan open. You can ask for a new one after it is repaid.', 'तपाईंको ऋण चालु छ। चुक्ता भएपछि मात्र नयाँ ऋण माग्न सकिन्छ।')}</div>}

        {toWitness.length > 0 && (
          <div className="card stack" style={{ borderLeft: '4px solid var(--gold)' }}>
            <h2><PenLine className="i" size={20} aria-hidden="true" /> {T('Asked to be a witness', 'साक्षी बस्न अनुरोध')}</h2>
            <LoanList loans={toWitness} showName />
          </div>
        )}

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
  const [w1, setW1] = useState('')
  const [w2, setW2] = useState('')
  const [cheque, setCheque] = useState<File | null>(null)
  const [sig, setSig] = useState<string | null>(null)
  const chequeUrl = useMemo(() => (cheque ? URL.createObjectURL(cheque) : null), [cheque])
  const { busy, error, run } = useAction()
  const s = settings!
  const interest = amount * Number(s.interest_pct_per_month) / 100 * s.loan_term_months
  const others = members.filter((m) => m.active && m.id !== me!.id)
  const opts = (exclude: string[]) => others.filter((m) => !exclude.includes(m.id)).map((m) =>
    <option key={m.id} value={m.id}>{(lang === 'np' && m.full_name_np) || m.full_name}</option>)
  return (
    <form className="card form" onSubmit={(e) => { e.preventDefault(); run(async () => {
      if (!cheque) throw new Error(T('Add a photo of the signed cheque.', 'हस्ताक्षर गरिएको चेकको फोटो राख्नुहोस्।'))
      if (!sig) throw new Error(T('Please sign the request.', 'कृपया अनुरोधमा हस्ताक्षर गर्नुहोस्।'))
      const row = must(await supabase.from('loans').insert({
        member_id: me!.id, amount, purpose: purpose || null, guarantor_id: guarantor,
        interest_pct_per_month: s.interest_pct_per_month, penalty_pct_per_month: s.penalty_pct_per_month, term_months: s.loan_term_months,
      }).select('id').single())
      const blob = await shrinkImage(cheque, 1800, 0.85)
      const path = `${me!.id}/cheque-${row.id}.jpg`
      must(await supabase.storage.from('loan-docs').upload(path, blob, { contentType: 'image/jpeg', upsert: true }))
      must(await supabase.from('loans').update({ borrower_signature: sig, cheque_photo_path: path }).eq('id', row.id))
      must(await supabase.from('loan_witnesses').insert([w1, w2].map((member_id) => ({ loan_id: row.id, member_id }))))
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
          {opts([w1, w2])}
        </select>
      </Field>
      <Field label={T('Witness 1', 'साक्षी १')}>
        <select required value={w1} onChange={(e) => setW1(e.target.value)}>
          <option value="">{T('Choose…', 'छान्नुहोस्…')}</option>
          {opts([guarantor, w2])}
        </select>
      </Field>
      <Field label={T('Witness 2', 'साक्षी २')}>
        <select required value={w2} onChange={(e) => setW2(e.target.value)}>
          <option value="">{T('Choose…', 'छान्नुहोस्…')}</option>
          {opts([guarantor, w1])}
        </select>
      </Field>
      <div className="muted small">{T('Both witnesses get a notification and sign on their own phone. The treasurer sees the request after they have signed.', 'दुवै साक्षीलाई सूचना जान्छ र उहाँहरूले आफ्नै फोनबाट हस्ताक्षर गर्नुहुन्छ। हस्ताक्षरपछि मात्र कोषाध्यक्षले अनुरोध देख्नुहुन्छ।')}</div>
      <Field label={T('Photo of the signed cheque (amount filled in)', 'हस्ताक्षर गरिएको चेकको फोटो (रकम भरिएको)')}>
        <label className="btn secondary">
          <Camera className="i" size={18} aria-hidden="true" /> {cheque ? cheque.name : T('Take or choose photo', 'फोटो खिच्नुहोस् वा छान्नुहोस्')}
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => setCheque(e.target.files?.[0] ?? null)} />
        </label>
      </Field>
      {chequeUrl && <img src={chequeUrl} alt={T('Cheque photo', 'चेकको फोटो')} style={{ width: '100%', borderRadius: 10 }} />}
      <div className="alert small">
        {T('Interest', 'ब्याज')} {s.interest_pct_per_month}% {T('per month', 'प्रति महिना')} · {s.loan_term_months} {T('months', 'महिना')}<br />
        {T('If repaid on the due date you pay', 'म्यादमै तिर्दा जम्मा')} <strong><Money n={amount + interest} /></strong> ({T('interest', 'ब्याज')} <Money n={interest} />).
        {' '}{T('After the due date an extra', 'म्याद नाघेपछि थप')} {s.penalty_pct_per_month}% {T('a month penalty is added.', 'प्रति महिना हर्जाना लाग्छ।')}
      </div>
      <Field label={T('Your signature', 'तपाईंको हस्ताक्षर')}>
        <SignaturePad onChange={setSig} />
      </Field>
      <div className="muted small">{T('By signing you agree to the terms above and the fund\'s loan rules.', 'हस्ताक्षर गरेर तपाईं माथिका सर्त र कोषको ऋण नियम मान्नुहुन्छ।')}</div>
      {error && <div className="error">{error}</div>}
      <div className="row"><button className="btn" disabled={busy}>{busy ? T('Sending…', 'पठाउँदै…') : T('Send to witnesses', 'साक्षीलाई पठाउनुहोस्')}</button><button type="button" className="btn ghost" onClick={onClose}>{T('Cancel', 'रद्द')}</button></div>
    </form>
  )
}
