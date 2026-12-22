import { useEffect, useMemo, useState } from 'react'
import { useApp, useRoles, useT } from '../lib/app'
import { fileUrl, must, notify, shrinkImage, supabase } from '../lib/supabase'
import { adToBS, bsMonthName, lateFee, monthlyDueDate, recentBSMonths, todayNepal, toNpDigits } from '../lib/bs'
import { CircleAlert, CircleCheck, CircleDashed, Hourglass, QrCode, ReceiptText } from 'lucide-react'
import type { Contribution, Fine, Meeting, PaymentProof, Profile } from '../lib/types'
import { Avatar, BSDate, Empty, Field, Money, TopBar, useAction } from '../components/ui'
import { memberName } from '../lib/app'
import { BSDateInput } from '../components/BSDateInput'

type Ledger = { id: string; kind: 'income' | 'expense'; amount: number; description: string; entry_on: string }

export default function Contributions() {
  const T = useT()
  const roles = useRoles()
  const [tab, setTab] = useState<'month' | 'mine' | 'fines' | 'ledger'>(roles.isOfficer ? 'month' : 'mine')
  return (
    <>
      <TopBar title={T('Savings & payments', 'बचत तथा भुक्तानी')} back />
      <div className="page">
        {roles.isOfficer && (
          <div className="seg">
            <button className={tab === 'month' ? 'on' : ''} onClick={() => setTab('month')}>{T('By month', 'महिना अनुसार')}</button>
            <button className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>{T('Mine', 'मेरो')}</button>
            <button className={tab === 'fines' ? 'on' : ''} onClick={() => setTab('fines')}>{T('Fines', 'जरिवाना')}</button>
            <button className={tab === 'ledger' ? 'on' : ''} onClick={() => setTab('ledger')}>{T('Income/expense', 'आय/व्यय')}</button>
          </div>
        )}
        {tab === 'month' && roles.canMoney && <QrSettings />}
        {tab === 'month' && <MonthView />}
        {tab === 'fines' && <FinesView />}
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
  const [fines, setFines] = useState<Fine[]>([])
  useEffect(() => {
    supabase.from('contributions').select('*').eq('member_id', me!.id).then(({ data }) => setRows((data as Contribution[]) ?? []))
    supabase.from('fines').select('*').eq('member_id', me!.id).order('created_at', { ascending: false }).then(({ data }) => setFines((data as Fine[]) ?? []))
  }, [me])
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
      {fines.length > 0 && (
        <div className="card stack">
          <h2>{T('Meeting fines', 'बैठक जरिवाना')}</h2>
          <div className="list">{fines.map((f) => (
            <div key={f.id} className="row between small"><span><BSDate iso={f.created_at.slice(0, 10)} /></span><Money n={f.amount} />
              {f.paid_on ? <span className="badge">✓ {T('Paid', 'तिरियो')}</span> : <span className="badge red">{T('Unpaid', 'बाँकी')}</span>}</div>
          ))}</div>
        </div>
      )}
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
  const [proofs, setProofs] = useState<PaymentProof[]>([])
  const load = () => {
    supabase.from('contributions').select('*').or(`kind.eq.share,and(bs_year.eq.${y},bs_month.eq.${m})`).then(({ data }) => setRows((data as Contribution[]) ?? []))
    supabase.from('payment_proofs').select('*').eq('bs_year', y).eq('bs_month', m).eq('status', 'pending').then(({ data }) => setProofs((data as PaymentProof[]) ?? []))
  }
  useEffect(() => { load() }, [ym])
  const active = members.filter((x) => x.active)
  const paid = rows.filter((r) => r.kind === 'monthly')
  const monthTotal = paid.reduce((a, r) => a + Number(r.amount) + Number(r.late_fee), 0)
  const options = recentBSMonths(now, 84)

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
      <PayGrid active={active} paid={paid} proofs={proofs} late={!!settings && todayNepal() > monthlyDueDate(y, m, settings.due_day_bs)} />
      {proofs.length > 0 && <div className="alert"><ReceiptText className="i" size={18} aria-hidden="true" /> {proofs.length} {T(proofs.length === 1 ? 'receipt waiting to be checked' : 'receipts waiting to be checked', 'रसिद जाँच गर्न बाँकी')}</div>}
      <div className="muted small">{T('Due by day', 'बुझाउने अन्तिम गते')} {settings?.due_day_bs} · {settings?.late_fees_enabled ? <>{T('late fee', 'ढिलाइ शुल्क')} <Money n={settings?.late_fee_per_day} />/{T('day', 'दिन')}</> : T('late fees off', 'ढिलाइ शुल्क बन्द')}</div>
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
                {!c && proofs.filter((x) => x.member_id === p.id).map((pr) => <ProofReview key={pr.id} proof={pr} member={p} canAct={roles.canMoney} onDone={load} />)}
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
      <Field label={T('Paid on (BS)', 'बुझाएको मिति (वि.सं.)')}><BSDateInput value={paidOn} onChange={(v) => v && setPaidOn(v)} minYear={2070} /></Field>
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
          <Field label={T('Date (BS)', 'मिति')}><BSDateInput value={on} onChange={(v) => v && setOn(v)} minYear={2070} /></Field>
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

function ProofReview({ proof, member, canAct, onDone }: { proof: PaymentProof; member: Profile; canAct: boolean; onDone: () => void }) {
  const T = useT()
  const { settings, me } = useApp()
  const [url, setUrl] = useState<string | null>(null)
  const { busy, error, run } = useAction()
  useEffect(() => { fileUrl('receipts', proof.path).then(setUrl) }, [proof.path])
  const paidOn = todayNepal(new Date(proof.submitted_at))
  const fee = settings?.late_fees_enabled ? lateFee(proof.bs_year, proof.bs_month, paidOn, settings.due_day_bs, Number(settings.late_fee_per_day)) : 0
  return (
    <div className="card flat stack">
      <div className="row between small"><strong><ReceiptText className="i" size={18} aria-hidden="true" /> {T('Receipt uploaded', 'रसिद अपलोड गरियो')}</strong><BSDate iso={paidOn} /></div>
      {url && <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="receipt" style={{ width: '100%', maxHeight: 240, objectFit: 'contain', background: '#f2f2f2', borderRadius: 8 }} /></a>}
      <div className="small">{T('Says paid', 'तिरेको भनिएको')}: <Money n={proof.amount} />{fee > 0 && <> · {T('late fee', 'ढिलाइ शुल्क')} <Money n={fee} /></>}</div>
      {canAct && (
        <div className="row">
          <button className="btn sm" disabled={busy} onClick={() => run(async () => {
            const row = must(await supabase.from('contributions').insert({
              member_id: member.id, kind: 'monthly', bs_year: proof.bs_year, bs_month: proof.bs_month,
              amount: Number(settings!.monthly_amount), late_fee: fee, paid_on: paidOn, note: 'QR receipt', recorded_by: me!.id,
            }).select('id').single())
            must(await supabase.from('payment_proofs').update({ status: 'accepted' }).eq('id', proof.id))
            await notify('contribution_recorded', row.id)
            onDone()
          })}>✓ {T('Accept', 'स्वीकार')}</button>
          <button className="btn danger sm" disabled={busy} onClick={() => {
            const reason = prompt(T('Why is the receipt not accepted?', 'रसिद किन स्वीकार भएन?'))
            if (reason === null) return
            run(async () => {
              must(await supabase.from('payment_proofs').update({ status: 'rejected', reject_reason: reason }).eq('id', proof.id))
              await notify('proof_rejected', proof.id)
              onDone()
            })
          }}>{T('Reject', 'अस्वीकार')}</button>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  )
}

function QrSettings() {
  const T = useT()
  const { settings, reload } = useApp()
  const [url, setUrl] = useState<string | null>(null)
  const [text, setText] = useState(settings?.payment_instructions ?? '')
  const [open, setOpen] = useState(!settings?.payment_qr_path)
  const { busy, error, run } = useAction()
  useEffect(() => { fileUrl('fund-files', settings?.payment_qr_path).then(setUrl) }, [settings?.payment_qr_path])
  if (!open) return <button className="btn secondary sm" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}><QrCode className="i" size={18} aria-hidden="true" /> {T('Payment QR', 'भुक्तानी QR')}</button>
  return (
    <div className="card form">
      <div className="row between"><h2><QrCode className="i" size={18} aria-hidden="true" /> {T('Payment QR for members', 'सदस्यका लागि भुक्तानी QR')}</h2>{settings?.payment_qr_path && <button className="btn ghost sm" onClick={() => setOpen(false)}>{T('Close', 'बन्द')}</button>}</div>
      {url ? <img src={url} alt="QR" style={{ width: 200, margin: '0 auto', borderRadius: 8 }} /> : <div className="alert small">{T('Upload the fund account QR (eSewa, Khalti, Fonepay or bank) so members can pay from the app.', 'सदस्यहरूले एपबाट तिर्न सकून् भनेर कोषको खाताको QR (eSewa, Khalti, Fonepay वा बैंक) अपलोड गर्नुहोस्।')}</div>}
      <label className="btn secondary sm">
        {busy ? T('Uploading…', 'अपलोड हुँदैछ…') : url ? T('Replace QR', 'QR बदल्नुहोस्') : T('Upload QR image', 'QR फोटो अपलोड')}
        <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) run(async () => {
          const blob = await shrinkImage(f, 1200, 0.92)
          const path = `qr/qr-${Date.now()}.jpg`
          must(await supabase.storage.from('fund-files').upload(path, blob, { contentType: 'image/jpeg' }))
          must(await supabase.from('settings').update({ payment_qr_path: path }).eq('id', 1))
          if (settings?.payment_qr_path) await supabase.storage.from('fund-files').remove([settings.payment_qr_path])
          await reload()
        }) }} />
      </label>
      <Field label={T('Instructions shown under the QR (account name, number, remarks)', 'QR मुनि देखिने निर्देशन (खाताको नाम, नम्बर, कैफियत)')}>
        <textarea style={{ minHeight: 70 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={T('e.g. Sathi Bhai fund, NIC Asia 0123…, write your name in remarks', 'जस्तै: साथी भाइ कोष, NIC Asia 0123…, कैफियतमा आफ्नो नाम लेख्नुहोस्')} />
      </Field>
      <button className="btn sm" disabled={busy} onClick={() => run(async () => { must(await supabase.from('settings').update({ payment_instructions: text || null }).eq('id', 1)); await reload() })}>{T('Save instructions', 'निर्देशन सेभ')}</button>
      {error && <div className="error">{error}</div>}
    </div>
  )
}

function FinesView() {
  const T = useT()
  const { members, lang } = useApp()
  const roles = useRoles()
  const [rows, setRows] = useState<Fine[]>([])
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const { busy, error, run } = useAction()
  const load = () => supabase.from('fines').select('*').order('created_at', { ascending: false }).then(({ data }) => setRows((data as Fine[]) ?? []))
  useEffect(() => {
    load()
    supabase.from('meetings').select('*').eq('status', 'held').then(({ data }) => setMeetings((data as Meeting[]) ?? []))
  }, [])
  const unpaid = rows.filter((f) => !f.paid_on)
  return (
    <>
      <div className="grid2">
        <div className="stat"><div className="label">{T('Unpaid fines', 'नतिरेको जरिवाना')}</div><div className="value"><Money n={unpaid.reduce((a, f) => a + Number(f.amount), 0)} /></div></div>
        <div className="stat"><div className="label">{T('Collected', 'संकलन')}</div><div className="value"><Money n={rows.filter((f) => f.paid_on).reduce((a, f) => a + Number(f.amount), 0)} /></div></div>
      </div>
      <div className="muted small">{T('A fine is added automatically when someone is marked absent from a meeting without telling the group beforehand.', 'बैठकमा पहिले नै जानकारी नदिई अनुपस्थित भएमा जरिवाना स्वतः थपिन्छ।')}</div>
      <div className="card">
        {rows.length === 0 ? <Empty>{T('No fines.', 'कुनै जरिवाना छैन।')}</Empty> : (
          <div className="list">
            {rows.map((f) => (
              <div key={f.id} className="row">
                <div className="grow">
                  <strong className="ellipsis">{memberName(members, f.member_id, lang)}</strong>
                  <div className="muted small ellipsis">{meetings.find((m) => m.id === f.meeting_id)?.title ?? T('Meeting', 'बैठक')} · <BSDate iso={f.created_at.slice(0, 10)} /></div>
                </div>
                <Money n={f.amount} />
                {f.paid_on ? <span className="badge">✓ <BSDate iso={f.paid_on} /></span>
                  : roles.canMoney ? <button className="btn sm" disabled={busy} onClick={() => run(async () => { must(await supabase.from('fines').update({ paid_on: todayNepal() }).eq('id', f.id)); load() })}>{T('Mark paid', 'तिरेको')}</button>
                  : <span className="badge red">{T('Unpaid', 'बाँकी')}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
      {error && <div className="error">{error}</div>}
    </>
  )
}

/** One tile per member for the month, with a symbol and a word as well as colour. */
function PayGrid({ active, paid, proofs, late }: { active: Profile[]; paid: Contribution[]; proofs: PaymentProof[]; late: boolean }) {
  const T = useT()
  const { lang } = useApp()
  const kinds = {
    paid: { Icon: CircleCheck, label: T('Paid', 'बुझायो') },
    check: { Icon: Hourglass, label: T('Checking', 'जाँच हुँदै') },
    late: { Icon: CircleAlert, label: T('Late', 'ढिला') },
    due: { Icon: CircleDashed, label: T('Not yet', 'बाँकी') },
  }
  const status = (id: string): keyof typeof kinds =>
    paid.some((c) => c.member_id === id) ? 'paid' : proofs.some((p) => p.member_id === id) ? 'check' : late ? 'late' : 'due'
  const list = active.map((p) => ({ p, st: status(p.id) }))
  const order = { late: 0, check: 1, due: 2, paid: 3 }
  list.sort((a, b) => order[a.st] - order[b.st])
  return (
    <div className="card stack">
      <div className="paygrid">
        {list.map(({ p, st }) => {
          const { Icon, label } = kinds[st]
          const name = ((lang === 'np' && p.full_name_np) || p.full_name || '').split(' ')[0]
          return (
            <div key={p.id} className={`cell ${st}`} title={`${p.full_name}: ${label}`}>
              <span className="nm">{name}</span>
              <span className="st"><Icon size={15} aria-hidden="true" />{label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
