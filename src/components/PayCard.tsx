import { useEffect, useState } from 'react'
import { useApp, useT } from '../lib/app'
import { fileUrl, must, notify, shrinkImage, supabase } from '../lib/supabase'
import { adToBS, bsMonthName, daysBetween, monthlyDueDate, todayNepal } from '../lib/bs'
import type { Contribution, Fine, PaymentProof } from '../lib/types'
import { BSDate, Money, useAction } from './ui'
import { CircleCheck, QrCode, ReceiptText } from 'lucide-react'

/** "What I owe" for this month: QR to pay, receipt upload, status, late fee and unpaid fines. */
export function PayCard({ myPaid }: { myPaid: Contribution[] }) {
  const T = useT()
  const { me, settings, lang } = useApp()
  const today = todayNepal()
  const { y, m } = adToBS(today)
  const [proof, setProof] = useState<PaymentProof | null>(null)
  const [fines, setFines] = useState<Fine[]>([])
  const [qr, setQr] = useState<string | null>(null)
  const [showQr, setShowQr] = useState(false)
  const act = useAction()

  const load = async () => {
    const { data } = await supabase.from('payment_proofs').select('*').eq('member_id', me!.id).eq('bs_year', y).eq('bs_month', m)
      .order('submitted_at', { ascending: false }).limit(1)
    setProof(((data as PaymentProof[]) ?? [])[0] ?? null)
    const { data: f } = await supabase.from('fines').select('*').eq('member_id', me!.id).is('paid_on', null)
    setFines((f as Fine[]) ?? [])
  }
  useEffect(() => { load() }, [me?.id])
  useEffect(() => { fileUrl('fund-files', settings?.payment_qr_path).then(setQr) }, [settings?.payment_qr_path])

  if (!settings) return null
  const paid = myPaid.some((c) => c.kind === 'monthly' && c.bs_year === y && c.bs_month === m)
  const total = myPaid.reduce((a, c) => a + Number(c.amount), 0)
  const due = monthlyDueDate(y, m, settings.due_day_bs)
  const late = daysBetween(due, today)
  const lateFee = settings.late_fees_enabled && late > 0 ? late * Number(settings.late_fee_per_day) : 0
  const amount = Number(settings.monthly_amount) + lateFee
  const fineTotal = fines.reduce((a, f) => a + Number(f.amount), 0)
  const month = bsMonthName(m, lang)
  const owed = (paid || proof?.status === 'pending' ? 0 : amount) + fineTotal

  const upload = (file: File) => act.run(async () => {
    const blob = await shrinkImage(file, 1600, 0.85)
    const path = `${me!.id}/${y}-${m}-${Date.now()}.jpg`
    must(await supabase.storage.from('receipts').upload(path, blob, { contentType: 'image/jpeg' }))
    const row = must(await supabase.from('payment_proofs').insert({ member_id: me!.id, bs_year: y, bs_month: m, amount, path }).select('*').single())
    await notify('proof_submitted', row.id)
    await load()
  })

  return (
    <div className="card stack owe">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{T('What I owe', 'मैले तिर्नुपर्ने')}</h2>
        {owed > 0 && <span className="total"><Money n={owed} /></span>}
      </div>
      {!myPaid.some((c) => c.kind === 'share') && <div className="alert">{T('Share amount not recorded yet', 'शेयर रकम अझै जम्मा भएको छैन')} (<Money n={settings.share_amount} />)</div>}

      {paid ? (
        <div className="alert green"><CircleCheck className="i" size={18} aria-hidden="true" /> {month} {T('paid', 'को रकम बुझाइयो')}</div>
      ) : proof?.status === 'pending' ? (
        <div className="alert green"><ReceiptText className="i" size={18} aria-hidden="true" /> {T('Receipt sent. The treasurer will confirm it.', 'रसिद पठाइयो। कोषाध्यक्षले पुष्टि गर्नुहुनेछ।')}</div>
      ) : (
        <>
          <div className={`alert ${late > 0 ? 'red' : ''}`}>
            {month}: <strong><Money n={settings.monthly_amount} /></strong> {T('due by', 'बुझाउने अन्तिम दिन')} <BSDate iso={due} />
            {lateFee > 0 && <> · {T('late fee so far', 'हालसम्मको ढिलाइ शुल्क')} <strong><Money n={lateFee} /></strong> ({late} {late === 1 ? T('day', 'दिन') : T('days', 'दिन')})</>}
          </div>
          {proof?.status === 'rejected' && <div className="alert red small">{T('Your last receipt was not accepted', 'तपाईंको रसिद स्वीकार भएन')}{proof.reject_reason ? `: ${proof.reject_reason}` : ''}</div>}
          {!showQr ? (
            <button className="btn gold" onClick={() => setShowQr(true)}><QrCode className="i" size={20} aria-hidden="true" /> {T('Pay with QR', 'QR बाट तिर्नुहोस्')} · <Money n={amount} /></button>
          ) : (
            <div className="card flat stack center">
              {qr ? <img src={qr} alt="Payment QR" style={{ width: '100%', maxWidth: 280, margin: '0 auto', borderRadius: 8 }} /> :
                <div className="muted small">{T('The treasurer has not uploaded the QR yet.', 'कोषाध्यक्षले अझै QR राख्नुभएको छैन।')}</div>}
              {settings.payment_instructions && <div className="small pre">{settings.payment_instructions}</div>}
              <div className="small">{T('Amount to pay', 'तिर्नुपर्ने रकम')}: <strong><Money n={amount} /></strong></div>
              <div className="muted small">{T('After paying, upload a screenshot of the payment.', 'तिरेपछि भुक्तानीको स्क्रिनसट अपलोड गर्नुहोस्।')}</div>
              <label className="btn">
                {act.busy ? T('Uploading…', 'अपलोड हुँदैछ…') : T('Upload payment screenshot', 'भुक्तानीको स्क्रिनसट अपलोड')}
                <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
            </div>
          )}
        </>
      )}
      {fineTotal > 0 && <div className="alert red small">{T('Unpaid meeting fines', 'नतिरेको बैठक जरिवाना')}: <strong><Money n={fineTotal} /></strong> ({fines.length})</div>}
      {act.error && <div className="error">{act.error}</div>}
      <div className="row between small muted"><span>{T('Total I have paid so far', 'मैले हालसम्म जम्मा गरेको')}</span><strong><Money n={total} /></strong></div>
    </div>
  )
}
