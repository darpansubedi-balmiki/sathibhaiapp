import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { adToBS, todayNepal } from '../lib/bs'
import { loanState } from '../lib/loanCalc'
import type { Contribution, Fine, Loan, LoanPayment, Summary } from '../lib/types'
import { BSDate, Empty, Loading, LoanStatusBadge, Money, TopBar } from '../components/ui'

type Ledger = { kind: 'income' | 'expense'; amount: number; entry_on: string }
const num = (x: unknown) => Number(x ?? 0)
/** Nepali fiscal year (from Shrawan), e.g. "2082/83". */
const fiscalYear = (iso: string) => { const { y, m } = adToBS(iso); const fy = m >= 4 ? y : y - 1; return `${fy}/${String((fy + 1) % 100).padStart(2, '0')}` }

/** Treasurer and chairman: what the fund has collected and earned so far, including past records. */
export default function Report() {
  const T = useT()
  const roles = useRoles()
  const { members, lang } = useApp()
  const [d, setD] = useState<{ sum: Summary; loans: Loan[]; pays: LoanPayment[]; contribs: Contribution[]; fines: Fine[]; ledger: Ledger[] } | null>(null)

  useEffect(() => {
    if (!roles.canMoney) return
    ;(async () => {
      const [s, l, p, c, f, g] = await Promise.all([
        supabase.rpc('fund_summary'),
        supabase.from('loans').select('*').in('status', ['disbursed', 'repaid']).order('disbursed_on', { ascending: false }),
        supabase.from('loan_payments').select('*'),
        supabase.from('contributions').select('*'),
        supabase.from('fines').select('*').not('paid_on', 'is', null),
        supabase.from('ledger_entries').select('kind, amount, entry_on'),
      ])
      setD({ sum: s.data as Summary, loans: (l.data as Loan[]) ?? [], pays: (p.data as LoanPayment[]) ?? [], contribs: (c.data as Contribution[]) ?? [],
        fines: (f.data as Fine[]) ?? [], ledger: (g.data as Ledger[]) ?? [] })
    })()
  }, [roles.canMoney])

  if (!roles.canMoney) return <><TopBar title={T('Fund report', 'कोष प्रतिवेदन')} back /><div className="page"><Empty>{T('Only the treasurer and chairman can see this.', 'कोषाध्यक्ष र संयोजकले मात्र हेर्न सक्नुहुन्छ।')}</Empty></div></>
  if (!d) return <><TopBar title={T('Fund report', 'कोष प्रतिवेदन')} back /><Loading /></>

  const s = d.sum
  const collected = num(s.shares) + num(s.monthly) + num(s.late_fees) + num(s.fines) + num(s.other_income)
  const earned = num(s.interest_earned) + num(s.penalty_earned)
  const outstanding = num(s.lent_total) - num(s.principal_repaid)
  const cash = collected + earned + num(s.principal_repaid) - num(s.lent_total) - num(s.expenses)
  const today = todayNepal()
  const stillToCollect = d.loans.filter((l) => l.status === 'disbursed').reduce((a, l) => {
    const st = loanState(l, d.pays.filter((p) => p.loan_id === l.id), today)
    return a + st.interestDue + st.penaltyDue
  }, 0)

  // Per fiscal year: money collected from members, and earned from loans.
  const years = new Map<string, { collected: number; earned: number; lent: number }>()
  const add = (iso: string | null, k: 'collected' | 'earned' | 'lent', v: number) => {
    if (!iso || !v) return
    const fy = fiscalYear(iso.slice(0, 10))
    const row = years.get(fy) ?? { collected: 0, earned: 0, lent: 0 }
    row[k] += v; years.set(fy, row)
  }
  d.contribs.forEach((c) => add(c.paid_on, 'collected', num(c.amount) + num(c.late_fee)))
  d.fines.forEach((f) => add(f.paid_on, 'collected', num(f.amount)))
  d.ledger.filter((g) => g.kind === 'income').forEach((g) => add(g.entry_on, 'collected', num(g.amount)))
  d.pays.forEach((p) => add(p.paid_on, 'earned', num(p.interest_part) + num(p.penalty_part)))
  d.loans.forEach((l) => add(l.disbursed_on, 'lent', num(l.amount)))
  const yearRows = [...years.entries()].sort((a, b) => b[0].localeCompare(a[0]))

  const Row = ({ k, v, bold }: { k: string; v: number; bold?: boolean }) => (
    <div className="row between" style={{ alignItems: 'baseline' }}><span className={bold ? '' : 'muted'} style={{ flex: 1 }}>{k}</span><span style={{ whiteSpace: 'nowrap' }}>{bold ? <strong><Money n={v} /></strong> : <Money n={v} />}</span></div>
  )

  return (
    <>
      <TopBar title={T('Fund report', 'कोष प्रतिवेदन')} back />
      <div className="page">
        <div className="grid2">
          <div className="card hero stack">
            <div className="muted small">{T('Total collected from members', 'सदस्यबाट जम्मा संकलन')}</div>
            <div className="big" style={{ fontSize: '1.5rem' }}><Money n={collected} /></div>
          </div>
          <div className="card hero stack">
            <div className="muted small">{T('Earned from loans', 'ऋणबाट आम्दानी')}</div>
            <div className="big" style={{ fontSize: '1.5rem' }}><Money n={earned} /></div>
          </div>
        </div>

        <div className="card stack">
          <h2>{T('Money collected', 'संकलन')}</h2>
          <Row k={T('Share capital', 'शेयर पूँजी')} v={num(s.shares)} />
          <Row k={T('Monthly savings', 'मासिक बचत')} v={num(s.monthly)} />
          <Row k={T('Late fees', 'ढिलाइ शुल्क')} v={num(s.late_fees)} />
          <Row k={T('Meeting fines', 'बैठक जरिवाना')} v={num(s.fines)} />
          <Row k={T('Other income', 'अन्य आम्दानी')} v={num(s.other_income)} />
          <Row k={T('Total collected', 'जम्मा संकलन')} v={collected} bold />
        </div>

        <div className="card stack">
          <h2>{T('Loans', 'ऋण')}</h2>
          <Row k={T('Total lent so far', 'हालसम्म दिइएको ऋण')} v={num(s.lent_total)} />
          <Row k={T('Principal repaid', 'फिर्ता आएको साँवा')} v={num(s.principal_repaid)} />
          <Row k={T('Still out on loan', 'हाल ऋणमा रहेको')} v={outstanding} />
          <Row k={T('Interest earned', 'ब्याज आम्दानी')} v={num(s.interest_earned)} />
          <Row k={T('Penalty earned', 'हर्जाना आम्दानी')} v={num(s.penalty_earned)} />
          <Row k={T('Total earned from loans', 'ऋणबाट जम्मा आम्दानी')} v={earned} bold />
          <Row k={T('Interest and penalty due today on running loans', 'चालु ऋणमा आजसम्म उठ्न बाँकी ब्याज र हर्जाना')} v={stillToCollect} />
        </div>

        <div className="card stack">
          <h2>{T('Cash', 'नगद')}</h2>
          <Row k={T('Expenses', 'खर्च')} v={num(s.expenses)} />
          <Row k={T('Cash with the fund now', 'हाल कोषमा रहेको नगद')} v={cash} bold />
          <Row k={T('Fund value (cash + money out on loan)', 'कोषको जम्मा मूल्य (नगद + ऋणमा)')} v={cash + outstanding} bold />
        </div>

        <div className="card stack">
          <h2>{T('By fiscal year', 'आर्थिक वर्ष अनुसार')}</h2>
          {yearRows.length === 0 ? <div className="muted small">{T('Nothing recorded yet.', 'अहिलेसम्म केही छैन।')}</div> : (
            <table className="grid">
              <thead><tr><th>{T('Year', 'वर्ष')}</th><th>{T('Collected', 'संकलन')}</th><th>{T('Lent', 'ऋण दिइएको')}</th><th>{T('Loan earnings', 'ऋण आम्दानी')}</th></tr></thead>
              <tbody>{yearRows.map(([fy, r]) => <tr key={fy}><td>{fy}</td><td><Money n={r.collected} /></td><td><Money n={r.lent} /></td><td><Money n={r.earned} /></td></tr>)}</tbody>
            </table>
          )}
        </div>

        <div className="card stack">
          <h2>{T('Earnings by loan', 'ऋण अनुसार आम्दानी')}</h2>
          {d.loans.length === 0 ? <div className="muted small">{T('No loans yet.', 'ऋण छैन।')}</div> : (
            <div className="list">
              {d.loans.map((l) => {
                const ps = d.pays.filter((p) => p.loan_id === l.id)
                const got = ps.reduce((a, p) => a + num(p.interest_part) + num(p.penalty_part), 0)
                return (
                  <Link key={l.id} to={`/loans/${l.id}`} className="row" style={{ color: 'inherit' }}>
                    <div className="grow">
                      <strong className="ellipsis">{memberName(members, l.member_id, lang)}</strong>
                      <div className="muted small"><Money n={l.amount} /> · <BSDate iso={l.disbursed_on} />{l.is_historic ? ` · ${T('past entry', 'पुरानो प्रविष्टि')}` : ''}</div>
                    </div>
                    <div className="right"><div><strong><Money n={got} /></strong></div><LoanStatusBadge s={l.status} /></div>
                  </Link>
                )
              })}
            </div>
          )}
        </div>
        <div className="muted small">{T('Includes past records entered by the treasurer.', 'कोषाध्यक्षले प्रविष्टि गरेका पुराना विवरण समेत समावेश छन्।')}</div>
      </div>
    </>
  )
}
