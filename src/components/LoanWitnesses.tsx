import { useEffect, useState } from 'react'
import { CircleCheck, CircleDashed, CircleX, Camera, PenLine } from 'lucide-react'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { fileUrl, must, notify, shrinkImage, supabase } from '../lib/supabase'
import { loanReadiness } from '../lib/loanReady'
import type { Loan, LoanWitness } from '../lib/types'
import { BSDate, Money, useAction } from './ui'
import { SignatureImg } from './SignaturePad'
import { SignChooser } from './MySignature'

/** Signatures, cheque photo and witnesses for a loan request. */
export function LoanSignatures({ loan, witnesses, onChange }: { loan: Loan; witnesses: LoanWitness[]; onChange: () => void }) {
  const T = useT()
  const { me, members, lang, settings } = useApp()
  const roles = useRoles()
  const act = useAction()
  const [cheque, setCheque] = useState<string | null>(null)
  const [sig, setSig] = useState<string | null>(null)
  const isMine = loan.member_id === me!.id
  const open = loan.status === 'requested'
  const min = settings?.min_witnesses ?? 2
  const r = loanReadiness(loan, witnesses, min)
  const myRow = witnesses.find((w) => w.member_id === me!.id)
  const name = (id: string) => memberName(members, id, lang)

  useEffect(() => { fileUrl('loan-docs', loan.cheque_photo_path).then(setCheque).catch(() => setCheque(null)) }, [loan.cheque_photo_path])

  const sign = () => act.run(async () => {
    if (!sig) throw new Error(T('Please sign in the box first.', 'पहिले बाकसमा हस्ताक्षर गर्नुहोस्।'))
    must(await supabase.from('loan_witnesses').update({ status: 'signed', signature: sig }).eq('loan_id', loan.id).eq('member_id', me!.id))
    await notify('loan_witness_signed', loan.id)
    onChange()
  })
  const decline = () => {
    const reason = prompt(T('Why can you not be a witness? (the borrower will see this)', 'किन साक्षी बस्न सक्नुहुन्न? (ऋणीले देख्नुहुनेछ)'))
    if (reason === null) return
    act.run(async () => {
      must(await supabase.from('loan_witnesses').update({ status: 'declined', decline_reason: reason || null }).eq('loan_id', loan.id).eq('member_id', me!.id))
      await notify('loan_witness_declined', loan.id)
      onChange()
    })
  }
  const borrowerSign = () => act.run(async () => {
    if (!sig) throw new Error(T('Please sign in the box first.', 'पहिले बाकसमा हस्ताक्षर गर्नुहोस्।'))
    must(await supabase.from('loans').update({ borrower_signature: sig }).eq('id', loan.id))
    onChange()
  })
  const uploadCheque = (file: File) => act.run(async () => {
    const blob = await shrinkImage(file, 1800, 0.85)
    const path = `${me!.id}/cheque-${loan.id}-${Date.now()}.jpg`
    must(await supabase.storage.from('loan-docs').upload(path, blob, { contentType: 'image/jpeg' }))
    must(await supabase.from('loans').update({ cheque_photo_path: path }).eq('id', loan.id))
    onChange()
  })
  const replace = (oldId: string | null, newId: string) => act.run(async () => {
    if (oldId) must(await supabase.from('loan_witnesses').delete().eq('loan_id', loan.id).eq('member_id', oldId))
    must(await supabase.from('loan_witnesses').insert({ loan_id: loan.id, member_id: newId }))
    await notify('loan_requested', loan.id)
    onChange()
  })

  const taken = [loan.member_id, loan.guarantor_id, ...witnesses.map((w) => w.member_id)]
  const choices = members.filter((m) => m.active && !taken.includes(m.id))
  const Picker = ({ oldId }: { oldId: string | null }) => (
    <select defaultValue="" disabled={act.busy} onChange={(e) => e.target.value && replace(oldId, e.target.value)}>
      <option value="">{oldId ? T('Choose someone else…', 'अर्को व्यक्ति छान्नुहोस्…') : T('Add a witness…', 'साक्षी थप्नुहोस्…')}</option>
      {choices.map((m) => <option key={m.id} value={m.id}>{(lang === 'np' && m.full_name_np) || m.full_name}</option>)}
    </select>
  )
  const Status = ({ w }: { w: LoanWitness }) =>
    w.status === 'signed' ? <span className="badge"><CircleCheck size={14} aria-hidden="true" /> {T('Signed', 'हस्ताक्षर गरे')}</span>
      : w.status === 'declined' ? <span className="badge red"><CircleX size={14} aria-hidden="true" /> {T('Declined', 'अस्वीकार')}</span>
        : <span className="badge gold"><CircleDashed size={14} aria-hidden="true" /> {T('Waiting', 'पर्खँदै')}</span>

  return (
    <>
      {open && myRow?.status === 'pending' && (
        <div className="card stack" style={{ borderLeft: '4px solid var(--gold)' }}>
          <h2><PenLine className="i" size={20} aria-hidden="true" /> {T('You are asked to be a witness', 'तपाईंलाई साक्षी बस्न अनुरोध गरिएको छ')}</h2>
          <p className="small">
            {T('By signing you confirm that', 'हस्ताक्षर गरेर तपाईं पुष्टि गर्नुहुन्छ कि')} <strong>{name(loan.member_id)}</strong> {T('is asking the fund for a loan of', 'ले कोषबाट')} <strong><Money n={loan.amount} /></strong>{T(' on the terms shown on this page, with a signed cheque as security.', ' ऋण माग्नुभएको हो, यस पृष्ठका सर्त र हस्ताक्षरित चेक सुरक्षणसहित।')}
          </p>
          <SignChooser onChange={setSig} />
          <div className="row">
            <button className="btn" disabled={act.busy || !sig} onClick={sign}>{T('Sign as witness', 'साक्षीको रूपमा हस्ताक्षर')}</button>
            <button className="btn ghost" disabled={act.busy} onClick={decline}>{T('I can\'t', 'सक्दिनँ')}</button>
          </div>
        </div>
      )}

      <div className="card stack">
        <h2>{T('Signatures and cheque', 'हस्ताक्षर र चेक')}</h2>
        {open && (
          <div className="checklist">
            {[
              [r.signedByBorrower, T('Borrower signed', 'ऋणीले हस्ताक्षर गरे')],
              [r.cheque, T('Cheque photo added', 'चेकको फोटो राखियो')],
              [r.witnessesDone, `${T('Witnesses signed', 'साक्षीले हस्ताक्षर गरे')} (${r.signed}/${min})`],
            ].map(([ok, label]) => (
              <div key={String(label)} className={ok ? 'ok' : 'no'}>
                {ok ? <CircleCheck size={18} aria-hidden="true" /> : <CircleDashed size={18} aria-hidden="true" />}{label}
              </div>
            ))}
          </div>
        )}

        <div className="wit">
          <div className="row between"><strong>{name(loan.member_id)}</strong><span className="muted small">{T('Borrower', 'ऋणी')}</span></div>
          {loan.borrower_signature
            ? <><SignatureImg src={loan.borrower_signature} label={T('Borrower signature', 'ऋणीको हस्ताक्षर')} />{loan.borrower_signed_at && <span className="muted small"><BSDate iso={loan.borrower_signed_at.slice(0, 10)} /></span>}</>
            : open && isMine ? (
              <>
                <SignChooser onChange={setSig} />
                <button className="btn sm" style={{ justifySelf: 'start' }} disabled={act.busy || !sig} onClick={borrowerSign}>{T('Save my signature', 'मेरो हस्ताक्षर सेभ गर्नुहोस्')}</button>
              </>
            ) : <span className="muted small">{T('Not signed yet', 'हस्ताक्षर बाँकी')}</span>}
        </div>

        {(isMine || roles.canMoney) && (
          <div className="wit">
            <strong>{T('Security cheque', 'सुरक्षण चेक')}</strong>
            {cheque ? <a href={cheque} target="_blank" rel="noreferrer"><img src={cheque} alt={T('Cheque photo', 'चेकको फोटो')} style={{ width: '100%', borderRadius: 10 }} /></a>
              : <span className="muted small">{T('No photo yet', 'फोटो छैन')}</span>}
            {open && isMine && (
              <label className="btn secondary sm" style={{ justifySelf: 'start' }}>
                <Camera className="i" size={16} aria-hidden="true" /> {loan.cheque_photo_path ? T('Replace photo', 'फोटो बदल्नुहोस्') : T('Add cheque photo', 'चेकको फोटो राख्नुहोस्')}
                <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files?.[0] && uploadCheque(e.target.files[0])} />
              </label>
            )}
          </div>
        )}

        {witnesses.map((w, i) => (
          <div key={w.member_id} className="wit">
            <div className="row between"><strong>{T('Witness', 'साक्षी')} {i + 1}: {name(w.member_id)}</strong><Status w={w} /></div>
            {w.status === 'signed' && <><SignatureImg src={w.signature} label={`${T('Signature of', 'हस्ताक्षर:')} ${name(w.member_id)}`} />{w.signed_at && <span className="muted small"><BSDate iso={w.signed_at.slice(0, 10)} /></span>}</>}
            {w.status === 'declined' && w.decline_reason && <span className="small muted">“{w.decline_reason}”</span>}
            {open && isMine && w.status !== 'signed' && <Picker oldId={w.member_id} />}
          </div>
        ))}
        {open && isMine && witnesses.length < min && <Picker oldId={null} />}
        {act.error && <div className="error">{act.error}</div>}
      </div>
    </>
  )
}
