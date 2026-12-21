import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useApp, useRoles, useT } from '../lib/app'
import { must, supabase } from '../lib/supabase'
import type { Settings } from '../lib/types'
import { Field, TopBar, useAction } from '../components/ui'

export default function SettingsPage() {
  const T = useT()
  const { settings, reload } = useApp()
  const { isChairman } = useRoles()
  const [s, setS] = useState<Settings>(settings!)
  const [ok, setOk] = useState(false)
  const { busy, error, run } = useAction()
  if (!isChairman) return <Navigate to="/" />
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => { setOk(false); setS({ ...s, [k]: Number(e.target.value) }) }
  return (
    <>
      <TopBar title={T('Fund settings', 'कोष सेटिङ')} back />
      <form className="page" onSubmit={(e) => { e.preventDefault(); run(async () => {
        const { fund_name, share_amount, monthly_amount, late_fee_per_day, due_day_bs, late_fees_enabled, loan_min, loan_max, interest_pct_per_month, penalty_pct_per_month, loan_term_months, min_witnesses, profit_split, meeting_absence_fine, chairman_email } = s
        must(await supabase.from('settings').update({ fund_name, share_amount, monthly_amount, late_fee_per_day, due_day_bs, late_fees_enabled, loan_min, loan_max, interest_pct_per_month, penalty_pct_per_month, loan_term_months, min_witnesses, profit_split, meeting_absence_fine, chairman_email: chairman_email?.trim() || null, updated_at: new Date().toISOString() }).eq('id', 1))
        await reload(); setOk(true)
      }) }}>
        <div className="card form">
          <h2>{T('Savings', 'बचत')}</h2>
          <div className="two">
            <Field label={T('Share (once)', 'शेयर (एक पटक)')}><input type="number" value={s.share_amount} onChange={num('share_amount')} /></Field>
            <Field label={T('Monthly amount', 'मासिक रकम')}><input type="number" value={s.monthly_amount} onChange={num('monthly_amount')} /></Field>
          </div>
          <div className="two">
            <Field label={T('Due day of BS month', 'हरेक महिनाको बुझाउने गते')}><input type="number" min={1} max={32} value={s.due_day_bs} onChange={num('due_day_bs')} /></Field>
            <Field label={T('Late fee per day', 'प्रतिदिन ढिलाइ शुल्क')}><input type="number" value={s.late_fee_per_day} onChange={num('late_fee_per_day')} /></Field>
          </div>
          <label className="row small"><input type="checkbox" checked={s.late_fees_enabled} onChange={(e) => { setOk(false); setS({ ...s, late_fees_enabled: e.target.checked }) }} /> {T('Charge late fees (turn on once the group agrees the due day)', 'ढिलाइ शुल्क लगाउने (बुझाउने गते तय भएपछि मात्र खोल्नुहोस्)')}</label>
        </div>
        <div className="card form">
          <h2>{T('Loans', 'ऋण')}</h2>
          <div className="two">
            <Field label={T('Minimum', 'न्यूनतम')}><input type="number" value={s.loan_min} onChange={num('loan_min')} /></Field>
            <Field label={T('Maximum', 'अधिकतम')}><input type="number" value={s.loan_max} onChange={num('loan_max')} /></Field>
          </div>
          <div className="two">
            <Field label={T('Interest % per month', 'मासिक ब्याज %')}><input type="number" step="0.01" value={s.interest_pct_per_month} onChange={num('interest_pct_per_month')} /></Field>
            <Field label={T('Penalty % per month', 'मासिक हर्जाना %')}><input type="number" step="0.01" value={s.penalty_pct_per_month} onChange={num('penalty_pct_per_month')} /></Field>
          </div>
          <div className="two">
            <Field label={T('Term (months)', 'अवधि (महिना)')}><input type="number" value={s.loan_term_months} onChange={num('loan_term_months')} /></Field>
            <Field label={T('Witnesses needed', 'आवश्यक साक्षी')}><input type="number" min={0} value={s.min_witnesses} onChange={num('min_witnesses')} /></Field>
          </div>
          <div className="muted small">{T('Changes apply to new loans only. Existing loans keep their rates.', 'परिवर्तन नयाँ ऋणमा मात्र लागू हुन्छ।')}</div>
        </div>
        <div className="card form">
          <h2>{T('Chairman account', 'संयोजकको खाता')}</h2>
          <Field label={T('Email that always gets the chairman portal', 'संयोजक पोर्टल पाउने इमेल')}><input type="email" value={s.chairman_email ?? ''} onChange={(e) => { setOk(false); setS({ ...s, chairman_email: e.target.value }) }} /></Field>
          <div className="muted small">{T('Whoever signs up with this email becomes chairman automatically. You can give roles to everyone else from their member page.', 'यो इमेलबाट खाता खोल्ने व्यक्ति स्वतः संयोजक हुनेछन्। अरूको पद सदस्य पेजबाट दिन सकिन्छ।')}</div>
        </div>
        <div className="card form">
          <h2>{T('Meetings', 'बैठक')}</h2>
          <Field label={T('Fine for missing a meeting without notice', 'सूचना नदिई बैठकमा अनुपस्थित भएमा जरिवाना')}><input type="number" min={0} value={s.meeting_absence_fine} onChange={num('meeting_absence_fine')} /></Field>
        </div>
        <div className="card form">
          <h2>{T('Profit split', 'नाफा बाँडफाँड')}</h2>
          <select value={s.profit_split} onChange={(e) => { setOk(false); setS({ ...s, profit_split: e.target.value as Settings['profit_split'] }) }}>
            <option value="undecided">{T('Not decided yet', 'अझै निर्णय भएको छैन')}</option>
            <option value="by_contribution">{T('In proportion to savings', 'बचतको अनुपातमा')}</option>
            <option value="equal">{T('Equal for everyone', 'सबैलाई बराबर')}</option>
          </select>
        </div>
        {error && <div className="error">{error}</div>}
        {ok && <div className="alert green">✓ {T('Saved', 'सेभ भयो')}</div>}
        <button className="btn block" disabled={busy}>{T('Save settings', 'सेटिङ सेभ गर्नुहोस्')}</button>
      </form>
    </>
  )
}
