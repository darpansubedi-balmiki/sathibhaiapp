import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp, useRoles, useT } from '../lib/app'
import { must, supabase } from '../lib/supabase'
import type { Loan } from '../lib/types'
import { Empty, Field, Loading, TopBar, useAction } from '../components/ui'
import { BSDateInput } from '../components/BSDateInput'

/** Treasurer/chairman: add or correct a loan from before the app was used. */
export default function PastLoan() {
  const { id } = useParams()
  const T = useT()
  const nav = useNavigate()
  const roles = useRoles()
  const { members, settings, lang } = useApp()
  const { busy, error, run } = useAction()
  const [f, setF] = useState<Partial<Loan> | null>(id ? null : {
    member_id: '', amount: 0, purpose: '', guarantor_id: null, status: 'disbursed', disbursed_on: '', closed_on: null,
    interest_pct_per_month: settings?.interest_pct_per_month ?? 9, penalty_pct_per_month: settings?.penalty_pct_per_month ?? 3,
    term_months: settings?.loan_term_months ?? 3, cheque_bank: '', cheque_no: '', note: '',
  })
  useEffect(() => {
    if (id) supabase.from('loans').select('*').eq('id', id).maybeSingle().then(({ data }) => setF(data as Loan))
  }, [id])

  if (!roles.canMoney) return <><TopBar title={T('Past loan', 'पुरानो ऋण')} back /><div className="page"><Empty>{T('Only the treasurer or chairman can do this.', 'कोषाध्यक्ष वा संयोजकले मात्र गर्न सक्नुहुन्छ।')}</Empty></div></>
  if (!f) return <><TopBar title="" back /><Loading /></>

  const set = (k: keyof Loan) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const people = members.filter((m) => m.id !== f.member_id)
  const save = () => run(async () => {
    const row = {
      member_id: f.member_id, amount: Number(f.amount), purpose: f.purpose || null, guarantor_id: f.guarantor_id || null,
      status: f.status, disbursed_on: f.disbursed_on, closed_on: f.status === 'repaid' ? f.closed_on : null,
      interest_pct_per_month: Number(f.interest_pct_per_month), penalty_pct_per_month: Number(f.penalty_pct_per_month), term_months: Number(f.term_months),
      cheque_bank: f.cheque_bank || null, cheque_no: f.cheque_no || null, note: f.note || null,
    }
    if (!row.member_id) throw new Error(T('Choose the member.', 'सदस्य छान्नुहोस्।'))
    if (!row.disbursed_on) throw new Error(T('Enter the date the loan was given.', 'ऋण दिएको मिति राख्नुहोस्।'))
    if (row.status === 'repaid' && !row.closed_on) throw new Error(T('Enter the date it was fully repaid.', 'पूरा चुक्ता भएको मिति राख्नुहोस्।'))
    if (id) {
      must(await supabase.from('loans').update(row).eq('id', id))
      nav(`/loans/${id}`, { replace: true })
    } else {
      const r = must(await supabase.from('loans').insert({ ...row, is_historic: true }).select('id').single())
      nav(`/loans/${r.id}`, { replace: true })
    }
  })
  const opt = (list: typeof members) => list.map((m) => <option key={m.id} value={m.id}>{(lang === 'np' && m.full_name_np) || m.full_name}</option>)

  return (
    <>
      <TopBar title={id ? T('Correct past loan', 'पुरानो ऋण सच्याउनुहोस्') : T('Add a past loan', 'पुरानो ऋण थप्नुहोस्')} back />
      <form className="page form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="alert small">{T('For loans given before the app was used. They count in the fund totals. After saving, add the repayments that were made, with their dates, on the loan page.', 'एप प्रयोग गर्नुअघि दिइएका ऋणका लागि। यी कोषको जम्मा हिसाबमा गनिन्छन्। सेभ गरेपछि ऋणको पृष्ठमा भएका भुक्तानीहरू मितिसहित थप्नुहोस्।')}</div>
        <Field label={T('Member who took the loan', 'ऋण लिने सदस्य')}>
          <select required disabled={!!id} value={f.member_id ?? ''} onChange={set('member_id')}><option value="">{T('Choose…', 'छान्नुहोस्…')}</option>{opt(members)}</select>
        </Field>
        <Field label={T('Amount', 'रकम')}><input type="number" inputMode="numeric" required min={1} value={f.amount || ''} onChange={set('amount')} /></Field>
        <Field label={T('Date given (BS)', 'ऋण दिएको मिति (वि.सं.)')}><BSDateInput value={f.disbursed_on || null} onChange={(v) => setF({ ...f, disbursed_on: v })} minYear={2070} /></Field>
        <Field label={T('Status now', 'हालको अवस्था')}>
          <select value={f.status} onChange={set('status')}>
            <option value="disbursed">{T('Still running', 'चालु छ')}</option>
            <option value="repaid">{T('Fully repaid', 'पूरा चुक्ता भयो')}</option>
          </select>
        </Field>
        {f.status === 'repaid' && <Field label={T('Date fully repaid (BS)', 'चुक्ता भएको मिति (वि.सं.)')}><BSDateInput value={f.closed_on || null} onChange={(v) => setF({ ...f, closed_on: v })} minYear={2070} /></Field>}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
          <Field label={T('Interest %/month', 'ब्याज %/महिना')}><input type="number" step="0.01" min={0} required value={f.interest_pct_per_month ?? ''} onChange={set('interest_pct_per_month')} /></Field>
          <Field label={T('Penalty %/month', 'हर्जाना %/महिना')}><input type="number" step="0.01" min={0} required value={f.penalty_pct_per_month ?? ''} onChange={set('penalty_pct_per_month')} /></Field>
          <Field label={T('Months', 'महिना')}><input type="number" min={1} required value={f.term_months ?? ''} onChange={set('term_months')} /></Field>
        </div>
        <Field label={T('Guarantor (optional)', 'जमानी (ऐच्छिक)')}>
          <select value={f.guarantor_id ?? ''} onChange={set('guarantor_id')}><option value="">{T('None recorded', 'उल्लेख छैन')}</option>{opt(people)}</select>
        </Field>
        <Field label={T('Purpose (optional)', 'प्रयोजन (ऐच्छिक)')}><input value={f.purpose ?? ''} onChange={set('purpose')} /></Field>
        <div className="two">
          <Field label={T('Cheque bank (optional)', 'चेकको बैंक (ऐच्छिक)')}><input value={f.cheque_bank ?? ''} onChange={set('cheque_bank')} /></Field>
          <Field label={T('Cheque no. (optional)', 'चेक नं. (ऐच्छिक)')}><input value={f.cheque_no ?? ''} onChange={set('cheque_no')} /></Field>
        </div>
        <Field label={T('Note (optional)', 'टिप्पणी (ऐच्छिक)')}><textarea rows={2} value={f.note ?? ''} onChange={set('note')} /></Field>
        {error && <div className="error">{error}</div>}
        <button className="btn" disabled={busy}>{busy ? T('Saving…', 'सेभ हुँदै…') : T('Save', 'सेभ गर्नुहोस्')}</button>
      </form>
    </>
  )
}
