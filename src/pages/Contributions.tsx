import { useEffect, useMemo, useState } from 'react'
import { useApp, useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import { adToBS, bsMonthName, lateFee, recentBSMonths, todayNepal, toNpDigits } from '../lib/bs'
import type { Contribution, Profile } from '../lib/types'
import { Avatar, BSDate, Empty, Field, Money, TopBar, useAction } from '../components/ui'
import { BSDateInput } from '../components/BSDateInput'

type Ledger = { id: string; kind: 'income' | 'expense'; amount: number; description: string; entry_on: string }

export default function Contributions() {
  const T = useT()
  const roles = useRoles()
  const [tab, setTab] = useState<'month' | 'mine' | 'ledger'>(roles.isOfficer ? 'month' : 'mine')
  return (
    <>
      <TopBar title={T('Savings & payments', 'बचत तथा भुक्तानी')} back />
      <div className="page">
        {roles.isOfficer && (
          <div className="seg">
            <button className={tab === 'month' ? 'on' : ''} onClick={() => setTab('month')}>{T('By month', 'महिना अनुसार')}</button>
            <button className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>{T('Mine', 'मेरो')}</button>
            <button className={tab === 'ledger' ? 'on' : ''} onClick={() => setTab('ledger')}>{T('Income/expense', 'आय/व्यय')}</button>
          </div>
        )}
        {tab === 'month' && <MonthView />}
        {tab === 'mine' && <MineView />}
        {tab === 'ledger' && <LedgerView />}
      </div>
    </>
  )
}

function MineView() {
  const T = useT()
  const { me, lang, settings } = useApp()
  const [rows, setRows] = useState<Contribution[]>([])
  useEffect(() => { supabase.from('contributions').select('*').eq('member_id', me!.id).then(({ data }) => setRows((data as Contribution[]) ?? [])) }, [me])
  const now = adToBS(todayNepal())
  const months = recentBSMonths(now, 12)
  const share = rows.find((r) => r.kind === 'share')
  const total = rows.reduce((a, r) => a + Number(r.amount), 0)
  const fees = rows.reduce((a, r) => a + Number(r.late_fee), 0)
  return (
    <>
      <div className="grid2">
        <div className="stat"><div className="label">{T('Total saved', 'जम्मा बचत')}</div><div className="value"><Money n={total} /></div></div>
        <div className="stat"><div className="label">{T('Late fees paid', 'ढिलाइ शुल्क')}</div><div className="value"><Money n={fees} /></div></div>
      </div>
      <div className="card stack">
        <div className="row between"><strong>{T('Share', 'शेयर')} (<Money n={settings?.share_amount} />)</strong>
          {share ? <span className="badge">✓ <BSDate iso={share.paid_on} /></span> : <span className="badge red">{T('Not paid', 'बाँकी')}</span>}</div>
      </div>
      <div className="card">
        <div className="list">
          {months.map(({ y, m }) => {
            const c = rows.find((r) => r.kind === 'monthly' && r.bs_year === y && r.bs_month === m)
            return (
              <div key={`${y}-${m}`} className="row between">
                <span>{bsMonthName(m, lang)} {lang === 'np' ? toNpDigits(y) : y}</span>
                {c ? <span className="badge">✓ <Money n={c.amount} />{Number(c.late_fee) > 0 && <> + <Money n={c.late_fee} /></>}</span> : <span className="badge grey">{T('Not paid', 'बाँकी')}</span>}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

function MonthView() {
  const T = useT()
  const { members, lang, settings } = useApp()
  const roles = useRoles()
  const now = adToBS(todayNepal())
  const [ym, setYm] = useState(`${now.y}-${now.m}`)
  const [y, m] = ym.split('-').map(Number)
  const [rows, setRows] = useState<Contribution[]>([])
  const [open, setOpen] = useState<{ member: Profile; kind: 'share' | 'monthly' } | null>(null)
  const load = () => supabase.from('contributions').select('*').or(`kind.eq.share,and(bs_year.eq.${y},bs_month.eq.${m})`).then(({ data }) => setRows((data as Contribution[]) ?? []))
  useEffect(() => { load() }, [ym])
  const active = members.filter((x) => x.active)
  const paid = rows.filter((r) => r.kind === 'monthly')
  const monthTotal = paid.reduce((a, r) => a + Number(r.amount) + Number(r.late_fee), 0)
  const options = recentBSMonths(now, 24)

  return (
    <>
      <div className="row">
        <select value={ym} onChange={(e) => setYm(e.target.value)} className="grow">
          {options.map((o) => <option key={`${o.y}-${o.m}`} value={`${o.y}-${o.m}`}>{bsMonthName(o.m, lang)} {o.y}</option>)}
        </select>
      </div>
      <div className="grid2">
        <div className="stat"><div className="label">{T('Paid this month', 'यो महिना बुझाएका')}</div><div className="value">{lang === 'np' ? toNpDigits(`${paid.length}/${active.length}`) : `${paid.length}/${active.length}`}</div></div>
        <div className="stat"><div className="label">{T('Collected', 'संकलन')}</div><div className="value"><Money n={monthTotal} /></div></div>
      </div>
      {!settings?.late_fees_enabled && roles.isChairman && <div className="alert small">{T('Late fees are off until you set the monthly due day in Settings.', 'मासिक बुझाउने गते सेटिङमा तय नगरेसम्म ढिलाइ शुल्क लाग्दैन।')}</div>}
      <div className="card">
        <div className="list">
          {active.map((p) => {
            const c = paid.find((r) => r.member_id === p.id)
            const s = rows.find((r) => r.member_id === p.id && r.kind === 'share')
            return (
              <div key={p.id} className="stack">
                <div className="row">
                  <Avatar p={p} />
                  <div className="grow">
                    <div className="ellipsis"><strong>{(lang === 'np' && p.full_name_np) || p.full_name}</strong></div>
                    <div className="row wrap small" style={{ gap: 4 }}>
                      {c ? <span className="badge">✓ <Money n={c.amount} /> · <BSDate iso={c.paid_on} /></span> : <span className="badge grey">{T('Not paid', 'बाँकी')}</span>}
                      {c && Number(c.late_fee) > 0 && <span className="badge red">{T('Fine', 'जरिवाना')} <Money n={c.late_fee} /></span>}
                      {!s && <span className="badge gold">{T('Share due', 'शेयर बाँकी')}</span>}
                    </div>
                  </div>
                  {roles.canMoney && !c && <button className="btn sm" onClick={() => setOpen({ member: p, kind: 'monthly' })}>{T('Record', 'जम्मा')}</button>}
                  {roles.canMoney && c && <UndoButton c={c} onDone={load} />}
                </div>
                {roles.canMoney && !s && open?.member.id !== p.id && <button className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setOpen({ member: p, kind: 'share' })}>+ {T('Record share', 'शेयर जम्मा गर्नुहोस्')}</button>}
                {open?.member.id === p.id && <RecordForm member={p} kind={open.kind} y={y} m={m} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load() }} />}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

function UndoButton({ c, onDone }: { c: Contribution; onDone: () => void }) {
  const T = useT()
  return <button className="btn ghost sm" title={T('Remove this entry', 'यो प्रविष्टि हटाउनुहोस्')} onClick={async () => {
    if (!confirm(T('Remove this payment entry?', 'यो भुक्तानी प्रविष्टि हटाउने?'))) return
    await supabase.from('contributions').delete().eq('id', c.id); onDone()
  }}>↺</button>
}

function RecordForm({ member, kind, y, m, onClose, onSaved }: { member: Profile; kind: 'share' | 'monthly'; y: number; m: number; onClose: () => void; onSaved: () => void }) {
  const T = useT()
  const { settings, me } = useApp()
  const [paidOn, setPaidOn] = useState<string>(todayNepal())
  const [amount, setAmount] = useState<number>(kind === 'share' ? Number(settings!.share_amount) : Number(settings!.monthly_amount))
  const autoFee = useMemo(() => kind === 'monthly' && settings?.late_fees_enabled ? lateFee(y, m, paidOn, settings.due_day_bs, Number(settings.late_fee_per_day)) : 0, [paidOn, kind, y, m, settings])
  const [fee, setFee] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const { busy, error, run } = useAction()
  const feeVal = fee ?? autoFee
  return (
    <form className="card flat form" onSubmit={(e) => { e.preventDefault(); run(async () => {
      const row = must(await supabase.from('contributions').insert({
        member_id: member.id, kind, bs_year: kind === 'monthly' ? y : null, bs_month: kind === 'monthly' ? m : null,
        amount, late_fee: feeVal, paid_on: paidOn, note: note || null, recorded_by: me!.id,
      }).select('id').single())
      await notify('contribution_recorded', row.id)
      onSaved()
    }) }}>
      <strong>{kind === 'share' ? T('Share payment', 'शेयर रकम') : T('Monthly payment', 'मासिक रकम')}</strong>
      <Field label={T('Paid on (BS)', 'बुझाएको मिति (वि.सं.)')}><BSDateInput value={paidOn} onChange={(v) => v && setPaidOn(v)} minYear={2080} /></Field>
      <div className="two">
        <Field label={T('Amount', 'रकम')}><input type="number" inputMode="numeric" min={0} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
        {kind === 'monthly' && <Field label={T('Late fee', 'ढिलाइ शुल्क')}><input type="number" inputMode="numeric" min={0} value={feeVal} onChange={(e) => setFee(Number(e.target.value))} /></Field>}
      </div>
      {kind === 'monthly' && autoFee > 0 && fee === null && <div className="small muted">{T('Calculated automatically', 'स्वतः हिसाब गरिएको')}: {Number(settings!.late_fee_per_day)} × {autoFee / Number(settings!.late_fee_per_day)} {T('days', 'दिन')}</div>}
      <Field label={T('Note (optional)', 'कैफियत (ऐच्छिक)')}><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {error && <div className="error">{error}</div>}
      <div className="row"><button className="btn" disabled={busy}>{T('Save', 'सेभ')}</button><button type="button" className="btn ghost" onClick={onClose}>{T('Cancel', 'रद्द')}</button></div>
    </form>
  )
}

function LedgerView() {
  const T = useT()
  const { me } = useApp()
  const roles = useRoles()
  const [rows, setRows] = useState<Ledger[]>([])
  const [kind, setKind] = useState<'income' | 'expense'>('expense')
  const [amount, setAmount] = useState('')
  const [desc, setDesc] = useState('')
  const [on, setOn] = useState<string>(todayNepal())
  const { busy, error, run } = useAction()
  const load = () => supabase.from('ledger_entries').select('*').order('entry_on', { ascending: false }).then(({ data }) => setRows((data as Ledger[]) ?? []))
  useEffect(() => { load() }, [])
  return (
    <>
      {roles.canMoney && (
        <form className="card form" onSubmit={(e) => { e.preventDefault(); run(async () => {
          must(await supabase.from('ledger_entries').insert({ kind, amount: Number(amount), description: desc, entry_on: on, recorded_by: me!.id }))
          setAmount(''); setDesc(''); load()
        }) }}>
          <div className="seg">
            <button type="button" className={kind === 'expense' ? 'on' : ''} onClick={() => setKind('expense')}>{T('Expense', 'खर्च')}</button>
            <button type="button" className={kind === 'income' ? 'on' : ''} onClick={() => setKind('income')}>{T('Other income', 'अन्य आम्दानी')}</button>
          </div>
          <Field label={T('Amount', 'रकम')}><input required type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label={T('Date (BS)', 'मिति')}><BSDateInput value={on} onChange={(v) => v && setOn(v)} minYear={2080} /></Field>
          <Field label={T('Description', 'विवरण')}><input required value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={T('e.g. bank charge, stationery', 'जस्तै: बैंक शुल्क, स्टेसनरी')} /></Field>
          {error && <div className="error">{error}</div>}
          <button className="btn" disabled={busy}>{T('Add', 'थप्नुहोस्')}</button>
        </form>
      )}
      <div className="card">
        {rows.length === 0 ? <Empty>{T('No entries yet.', 'अहिलेसम्म कुनै प्रविष्टि छैन।')}</Empty> : (
          <div className="list">
            {rows.map((r) => (
              <div key={r.id} className="row between">
                <div className="grow"><div>{r.description}</div><div className="muted small"><BSDate iso={r.entry_on} /></div></div>
                <strong style={{ color: r.kind === 'expense' ? 'var(--red)' : 'var(--green)' }}>{r.kind === 'expense' ? '−' : '+'}<Money n={r.amount} /></strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
