import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import { todayNepal, toNpDigits } from '../lib/bs'
import { loanState, splitPayment } from '../lib/loanCalc'
import type { Loan, LoanPayment, LoanStatus, LoanWitness, Witness } from '../lib/types'
import { LoanSignatures } from '../components/LoanWitnesses'
import { loanReadiness } from '../lib/loanReady'
import { BSDate, Field, Loading, LoanStatusBadge, Money, TopBar, useAction } from '../components/ui'
import { BSDateInput } from '../components/BSDateInput'
import { Banknote, FileText, History, Lock } from 'lucide-react'

const ORDER: LoanStatus[] = ['requested', 'treasurer_ok', 'approved', 'disbursed', 'repaid']

export default function LoanDetail() {
  const { id } = useParams()
  const T = useT()
  const { me, members, lang, settings } = useApp()
  const roles = useRoles()
  const [loan, setLoan] = useState<Loan | null>(null)
  const [pays, setPays] = useState<LoanPayment[]>([])
  const [wits, setWits] = useState<LoanWitness[]>([])
  const act = useAction()
  const load = async () => {
    const { data } = await supabase.from('loans').select('*').eq('id', id).maybeSingle()
    setLoan(data as Loan)
    const { data: p } = await supabase.from('loan_payments').select('*').eq('loan_id', id).order('paid_on')
    setPays((p as LoanPayment[]) ?? [])
    const { data: w } = await supabase.from('loan_witnesses').select('*').eq('loan_id', id).order('created_at')
    setWits((w as LoanWitness[]) ?? [])
  }
  useEffect(() => { load() }, [id])
  if (!loan) return <><TopBar title={T('Loan', 'ऋण')} back /><Loading /></>

  const today = todayNepal()
  const st = loanState(loan, pays, today)
  const isMine = loan.member_id === me!.id
  const n = (x: number) => (lang === 'np' ? toNpDigits(x) : String(x))

  const move = (status: LoanStatus, event: string, extra: Record<string, any> = {}) => act.run(async () => {
    must(await supabase.from('loans').update({ status, ...extra }).eq('id', loan.id))
    await notify(event, loan.id)
    await load()
  })
  const reject = () => {
    const reason = prompt(T('Reason for rejecting (the member will see this):', 'अस्वीकृत गर्नुको कारण (सदस्यले देख्नेछन्):'))
    if (reason !== null) move('rejected', 'loan_rejected', { rejection_reason: reason })
  }

  const ready = loanReadiness(loan, wits, settings?.min_witnesses ?? 2)
  const witnessDone = loan.status !== 'requested' || ready.witnessesDone
  const lastSigned = wits.map((w) => w.signed_at).filter(Boolean).sort().pop() ?? null
  const idx = ORDER.indexOf(loan.status)
  const steps: [string, string, string | null, string | null, boolean][] = [
    ['requested', T('Requested and signed', 'अनुरोध र हस्ताक्षर'), loan.requested_at, null, true],
    ['witnesses', T('Witnesses signed', 'साक्षीले हस्ताक्षर गरे'), witnessDone && wits.length ? lastSigned : null, null, witnessDone],
    ['treasurer_ok', T('Treasurer recommended', 'कोषाध्यक्षले सिफारिस गरे'), loan.treasurer_at, loan.treasurer_id, idx >= 1],
    ['approved', T('Chairman approved', 'संयोजकले स्वीकृत गरे'), loan.chairman_at, loan.chairman_id, idx >= 2],
    ['disbursed', T('Money handed over', 'रकम हस्तान्तरण'), loan.disbursed_on, null, idx >= 3],
    ['repaid', T('Fully repaid', 'पूरा चुक्ता'), loan.closed_on, null, idx >= 4],
  ]
  const nowStep = steps.findIndex((x) => !x[4])

  return (
    <>
      <TopBar title={T('Loan', 'ऋण')} back />
      <div className="page">
        <div className="card stack">
          <div className="row between">
            <div><div className="muted small">{memberName(members, loan.member_id, lang)}</div><h1 style={{ margin: 0 }}><Money n={loan.amount} /></h1></div>
            <LoanStatusBadge s={loan.status} />
          </div>
          {loan.is_historic && <div className="badge grey" style={{ justifySelf: 'start' }}><History size={14} aria-hidden="true" /> {T('Past loan, entered later', 'पुरानो ऋण, पछि प्रविष्टि गरिएको')}</div>}
          {loan.purpose && <div><span className="muted small">{T('Purpose', 'प्रयोजन')}:</span> {loan.purpose}</div>}
          <div><span className="muted small">{T('Guarantor', 'जमानी')}:</span> {memberName(members, loan.guarantor_id, lang)}</div>
          <div className="small muted">{n(loan.interest_pct_per_month)}% {T('a month', 'प्रति महिना')} · {n(loan.term_months)} {T('months', 'महिना')} · {T('penalty', 'हर्जाना')} +{n(loan.penalty_pct_per_month)}%</div>
          {loan.status === 'rejected' && <div className="alert red">{T('Rejected', 'अस्वीकृत')}{loan.rejection_reason ? `: ${loan.rejection_reason}` : ''}</div>}
        </div>

        {!['rejected', 'cancelled'].includes(loan.status) && (
          <div className="card timeline">
            {steps.map(([s, label, at, by, done], i) => (
              <div key={s} className={`step ${done ? 'done' : ''} ${i === nowStep ? 'now' : ''}`}>
                <div className="pip" />
                <div className="grow">{label}{at && <span className="muted small"> · <BSDate iso={at.slice(0, 10)} /></span>}{by && <span className="muted small"> · {memberName(members, by, lang)}</span>}</div>
              </div>
            ))}
          </div>
        )}

        {!['cancelled'].includes(loan.status) && (wits.length > 0 || loan.borrower_signature || loan.status === 'requested') && (
          <LoanSignatures loan={loan} witnesses={wits} onChange={load} />
        )}

        {/* ---- actions by role ---- */}
        {loan.status === 'requested' && roles.canMoney && !isMine && (
          <div className="card stack">
            <h2>{T('Treasurer review', 'कोषाध्यक्षको जाँच')}</h2>
            <p className="small muted">{T('Check that the fund has enough cash and the member is up to date with payments.', 'कोषमा पर्याप्त रकम छ र सदस्यले नियमित बचत बुझाएका छन् भनी जाँच गर्नुहोस्।')}</p>
            {!ready.ready && <div className="alert small">{T('You can recommend it once the borrower has signed, the cheque photo is added and both witnesses have signed.', 'ऋणीको हस्ताक्षर, चेकको फोटो र दुवै साक्षीको हस्ताक्षरपछि मात्र सिफारिस गर्न सकिन्छ।')}</div>}
            <div className="row"><button className="btn" disabled={act.busy || !ready.ready} onClick={() => move('treasurer_ok', 'loan_treasurer_ok')}>✓ {T('Recommend', 'सिफारिस गर्नुहोस्')}</button><button className="btn danger" disabled={act.busy} onClick={reject}>{T('Reject', 'अस्वीकृत')}</button></div>
          </div>
        )}
        {loan.status === 'requested' && isMine && (
          <button className="btn ghost" disabled={act.busy} onClick={() => confirm(T('Cancel this request?', 'यो अनुरोध रद्द गर्ने?')) && move('cancelled', 'loan_cancelled')}>{T('Cancel my request', 'मेरो अनुरोध रद्द गर्नुहोस्')}</button>
        )}
        {loan.status === 'treasurer_ok' && roles.isChairman && (
          <div className="card stack">
            <h2>{T('Chairman approval', 'संयोजकको स्वीकृति')}</h2>
            <div className="row"><button className="btn" disabled={act.busy} onClick={() => move('approved', 'loan_approved')}>✓ {T('Approve loan', 'ऋण स्वीकृत गर्नुहोस्')}</button><button className="btn danger" disabled={act.busy} onClick={reject}>{T('Reject', 'अस्वीकृत')}</button></div>
          </div>
        )}
        {loan.status === 'treasurer_ok' && !roles.isChairman && <div className="alert small">{T('Waiting for the chairman to approve.', 'संयोजकको स्वीकृति पर्खँदै।')}</div>}

        {['approved', 'disbursed', 'repaid'].includes(loan.status) && (
          <SecurityCard loan={loan} editable={roles.canMoney && loan.status === 'approved'} onSaved={load} />
        )}
        {['approved', 'disbursed', 'repaid'].includes(loan.status) && roles.isTreasurer && (
          <Link to={`/loans/${loan.id}/agreement`} className="btn secondary block"><FileText className="i" size={18} aria-hidden="true" /> {T('Saved loan agreement (कबुलियतनामा)', 'सुरक्षित ऋण सम्झौता तथा कबुलियतनामा')} <Lock className="i" size={14} aria-hidden="true" /></Link>
        )}
        {loan.is_historic && roles.canMoney && (
          <div className="row">
            <Link to={`/loans/${loan.id}/edit`} className="btn secondary sm">{T('Correct this past loan', 'पुरानो ऋण सच्याउनुहोस्')}</Link>
            <button className="btn ghost sm" disabled={act.busy} onClick={() => confirm(T('Delete this past loan and its repayments?', 'यो पुरानो ऋण र यसको भुक्तानी मेटाउने?')) && act.run(async () => {
              must(await supabase.from('loans').delete().eq('id', loan.id)); history.back()
            })}>{T('Delete entry', 'प्रविष्टि मेटाउनुहोस्')}</button>
          </div>
        )}
        {loan.status === 'approved' && roles.canMoney && <DisburseCard loan={loan} onDone={load} />}
        {loan.status === 'approved' && !roles.canMoney && isMine && <div className="alert small">{T('Approved. Meet the treasurer with your cheque, citizenship copy and 2 witnesses to collect the money.', 'स्वीकृत भयो। चेक, नागरिकताको प्रतिलिपि र २ जना साक्षी लिएर कोषाध्यक्षलाई भेट्नुहोस्।')}</div>}

        {['disbursed', 'repaid'].includes(loan.status) && (
          <div className="card stack">
            <h2>{T('Amount due', 'तिर्नुपर्ने रकम')}</h2>
            {loan.status === 'disbursed' && (st.daysOverdue > 0
              ? <div className="alert red">{T('Overdue by', 'म्याद नाघेको')} {n(st.daysOverdue)} {T('days', 'दिन')}</div>
              : <div className="alert green">{n(st.daysToDue ?? 0)} {T('days left · due', 'दिन बाँकी · अन्तिम मिति')} <BSDate iso={loan.due_on} /></div>)}
            <div className="list">
              <Line k={T('Principal left', 'बाँकी साँवा')} v={st.principalOutstanding} />
              <Line k={T('Interest due', 'बाँकी ब्याज')} v={st.interestDue} />
              <Line k={T('Penalty due', 'बाँकी हर्जाना')} v={st.penaltyDue} />
              <Line k={T('Total to pay today', 'आज तिर्नुपर्ने जम्मा')} v={st.totalDue} bold />
            </div>
            <div className="muted small">{T('Interest is counted per day (monthly rate ÷ 30). Full 3 months =', 'ब्याज दैनिक हिसाबमा (मासिक दर ÷ ३०)। पूरा ३ महिना =')} <Money n={st.fullTermInterest} /></div>
          </div>
        )}

        {['disbursed', 'repaid'].includes(loan.status) && (
          <div className="card stack">
            <h2>{T('Repayments', 'भुक्तानी')}</h2>
            {pays.length === 0 ? <div className="muted small">{T('No repayments yet.', 'अहिलेसम्म भुक्तानी छैन।')}</div> : (
              <table className="grid">
                <thead><tr><th>{T('Date', 'मिति')}</th><th>{T('Principal', 'साँवा')}</th><th>{T('Interest', 'ब्याज')}</th><th>{T('Penalty', 'हर्जाना')}</th></tr></thead>
                <tbody>{pays.map((p) => <tr key={p.id}><td><BSDate iso={p.paid_on} /></td><td><Money n={p.principal_part} /></td><td><Money n={p.interest_part} /></td><td><Money n={p.penalty_part} />
                  {loan.is_historic && roles.canMoney && <button className="btn ghost sm" aria-label={T('Delete repayment', 'भुक्तानी मेटाउनुहोस्')} onClick={() => confirm(T('Delete this repayment?', 'यो भुक्तानी मेटाउने?')) && act.run(async () => { must(await supabase.from('loan_payments').delete().eq('id', p.id)); await load() })}>×</button>}</td></tr>)}</tbody>
              </table>
            )}
            {(loan.status === 'disbursed' || loan.is_historic) && roles.canMoney && <PaymentForm loan={loan} pays={pays} onDone={load} />}
          </div>
        )}
        {act.error && <div className="error">{act.error}</div>}
      </div>
    </>
  )
}

function Line({ k, v, bold }: { k: string; v: number; bold?: boolean }) {
  return <div className="row between"><span className={bold ? '' : 'muted'}>{k}</span>{bold ? <strong><Money n={v} /></strong> : <span><Money n={v} /></span>}</div>
}

function SecurityCard({ loan, editable, onSaved }: { loan: Loan; editable: boolean; onSaved: () => void }) {
  const T = useT()
  const { settings } = useApp()
  const [f, setF] = useState(loan)
  const ws: Witness[] = [0, 1, 2].map((i) => f.witnesses?.[i] ?? { name: '', address: '', citizenship_no: '' })
  const { busy, error, run } = useAction()
  const [ok, setOk] = useState(false)
  const set = (k: keyof Loan) => (e: React.ChangeEvent<HTMLInputElement>) => { setOk(false); setF({ ...f, [k]: e.target.value }) }
  const setW = (i: number, k: keyof Witness, v: string) => { setOk(false); const next = [...ws]; next[i] = { ...next[i], [k]: v }; setF({ ...f, witnesses: next }) }

  if (!editable) {
    return (
      <div className="card stack">
        <h2>{T('Security cheque & witnesses', 'सुरक्षण चेक तथा साक्षी')}</h2>
        <div className="small">{[loan.cheque_bank, loan.cheque_branch].filter(Boolean).join(', ') || '–'} · {T('Cheque no.', 'चेक नं.')} {loan.cheque_no || '–'}{loan.cheque_amount ? <> · <Money n={loan.cheque_amount} /></> : null}</div>
        <div className="small muted">{T('Witnesses', 'साक्षी')}: {(loan.witnesses ?? []).map((w) => w.name).filter(Boolean).join(', ') || '–'}</div>
      </div>
    )
  }
  return (
    <form className="card form" onSubmit={(e) => { e.preventDefault(); run(async () => {
      must(await supabase.from('loans').update({
        cheque_bank: f.cheque_bank, cheque_branch: f.cheque_branch, cheque_account_name: f.cheque_account_name,
        cheque_account_no: f.cheque_account_no, cheque_no: f.cheque_no, cheque_amount: f.cheque_amount ? Number(f.cheque_amount) : null,
        citizenship_copy_received: f.citizenship_copy_received,
        witnesses: ws.filter((w) => w.name.trim()),
      }).eq('id', loan.id))
      setOk(true); onSaved()
    }) }}>
      <h2>{T('Security cheque', 'सुरक्षण चेक')}</h2>
      <div className="two">
        <Field label={T('Bank', 'बैंकको नाम')}><input value={f.cheque_bank ?? ''} onChange={set('cheque_bank')} /></Field>
        <Field label={T('Branch', 'शाखा')}><input value={f.cheque_branch ?? ''} onChange={set('cheque_branch')} /></Field>
      </div>
      <div className="two">
        <Field label={T('Account holder', 'खातावालाको नाम')}><input value={f.cheque_account_name ?? ''} onChange={set('cheque_account_name')} /></Field>
        <Field label={T('Account no.', 'खाता नं.')}><input value={f.cheque_account_no ?? ''} onChange={set('cheque_account_no')} /></Field>
      </div>
      <div className="two">
        <Field label={T('Cheque no.', 'चेक नं.')}><input value={f.cheque_no ?? ''} onChange={set('cheque_no')} /></Field>
        <Field label={T('Amount written on cheque', 'चेकमा लेखिएको रकम')}><input type="number" value={f.cheque_amount ?? ''} onChange={set('cheque_amount')} /></Field>
      </div>
      <label className="row small"><input type="checkbox" checked={f.citizenship_copy_received} onChange={(e) => setF({ ...f, citizenship_copy_received: e.target.checked })} /> {T('Citizenship copy received', 'नागरिकताको प्रतिलिपि प्राप्त भयो')}</label>
      <h2>{T('Witnesses', 'साक्षीहरू')} ({T('at least', 'कम्तीमा')} {settings?.min_witnesses})</h2>
      {ws.map((w, i) => (
        <div key={i} className="card flat form">
          <strong className="small">{T('Witness', 'साक्षी')} {i + 1}</strong>
          <Field label={T('Name', 'नाम')}><input value={w.name} onChange={(e) => setW(i, 'name', e.target.value)} /></Field>
          <div className="two">
            <Field label={T('Address', 'ठेगाना')}><input value={w.address} onChange={(e) => setW(i, 'address', e.target.value)} /></Field>
            <Field label={T('Citizenship no.', 'नागरिकता नं.')}><input value={w.citizenship_no} onChange={(e) => setW(i, 'citizenship_no', e.target.value)} /></Field>
          </div>
        </div>
      ))}
      {error && <div className="error">{error}</div>}
      {ok && <div className="alert green">✓ {T('Saved', 'सेभ भयो')}</div>}
      <button className="btn secondary" disabled={busy}>{T('Save security details', 'सुरक्षण विवरण सेभ गर्नुहोस्')}</button>
    </form>
  )
}

function DisburseCard({ loan, onDone }: { loan: Loan; onDone: () => void }) {
  const T = useT()
  const [on, setOn] = useState<string>(todayNepal())
  const { busy, error, run } = useAction()
  return (
    <div className="card form">
      <h2>{T('Hand over the money', 'रकम हस्तान्तरण')}</h2>
      <p className="small muted">{T('Save the cheque and witnesses above first. The 3-month period starts from this date.', 'पहिले माथिको चेक र साक्षी विवरण सेभ गर्नुहोस्। ३ महिनाको अवधि यही मितिबाट सुरु हुन्छ।')}</p>
      <Field label={T('Date given (BS)', 'दिएको मिति (वि.सं.)')}><BSDateInput value={on} onChange={(v) => v && setOn(v)} minYear={2070} /></Field>
      {error && <div className="error">{error}</div>}
      <button className="btn gold" disabled={busy} onClick={() => run(async () => {
        must(await supabase.from('loans').update({ status: 'disbursed', disbursed_on: on }).eq('id', loan.id))
        await notify('loan_disbursed', loan.id)
        onDone()
      })}><Banknote className="i" size={18} aria-hidden="true" /> {T('Money handed over', 'रकम दिइयो')}</button>
    </div>
  )
}

function PaymentForm({ loan, pays, onDone }: { loan: Loan; pays: LoanPayment[]; onDone: () => void }) {
  const T = useT()
  const { me } = useApp()
  const [on, setOn] = useState<string>(todayNepal())
  const st = loanState(loan, pays, on)
  const [amount, setAmount] = useState<number>(0)
  const auto = splitPayment(amount, st)
  const [override, setOverride] = useState<{ principal_part: number; interest_part: number; penalty_part: number } | null>(null)
  const parts = override ?? auto
  const { busy, error, run } = useAction()
  return (
    <form className="card flat form" onSubmit={(e) => { e.preventDefault(); run(async () => {
      must(await supabase.from('loan_payments').insert({ loan_id: loan.id, paid_on: on, principal_part: parts.principal_part, interest_part: parts.interest_part, penalty_part: parts.penalty_part, recorded_by: me!.id }))
      const after = loanState(loan, [...pays, { paid_on: on, ...parts }], on)
      if (loan.is_historic) {
        // Past records: no notifications, and the treasurer sets the status on the loan form.
      } else if (after.totalDue <= 0.5) {
        must(await supabase.from('loans').update({ status: 'repaid', closed_on: on }).eq('id', loan.id))
        await notify('loan_repaid', loan.id)
      } else {
        await notify('loan_payment', loan.id)
      }
      setAmount(0); setOverride(null); onDone()
    }) }}>
      <strong>{T('Record a repayment', 'भुक्तानी दर्ता')}</strong>
      <Field label={T('Date (BS)', 'मिति')}><BSDateInput value={on} onChange={(v) => v && setOn(v)} minYear={2070} /></Field>
      <div>
        <Field label={T('Amount received', 'प्राप्त रकम')}><input type="number" inputMode="numeric" min={1} required value={amount || ''} onChange={(e) => { setOverride(null); setAmount(Number(e.target.value)) }} /></Field>
      </div>
      <button type="button" className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => { setOverride(null); setAmount(st.totalDue) }}>{T('Full settlement', 'पूरा चुक्ता')}: <Money n={st.totalDue} /></button>
      <div className="small muted">{T('Split (penalty first, then interest, then principal). You can adjust.', 'बाँडफाँड (पहिले हर्जाना, अनि ब्याज, अनि साँवा)। मिलाउन सकिन्छ।')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
        {(['principal_part', 'interest_part', 'penalty_part'] as const).map((k) => (
          <Field key={k} label={k === 'principal_part' ? T('Principal', 'साँवा') : k === 'interest_part' ? T('Interest', 'ब्याज') : T('Penalty', 'हर्जाना')}>
            <input type="number" min={0} value={parts[k]} onChange={(e) => setOverride({ ...parts, [k]: Number(e.target.value) })} />
          </Field>
        ))}
      </div>
      {auto.extra > 0 && !override && <div className="alert small">{T('More than what is owed by', 'तिर्नुपर्नेभन्दा बढी')} <Money n={auto.extra} /></div>}
      {error && <div className="error">{error}</div>}
      <button className="btn" disabled={busy || amount <= 0}>{T('Save repayment', 'भुक्तानी सेभ गर्नुहोस्')}</button>
    </form>
  )
}
