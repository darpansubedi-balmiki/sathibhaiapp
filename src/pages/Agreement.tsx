import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { memberName, roleName, useApp, useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { formatBSNumeric, toNpDigits } from '../lib/bs'
import { amountInNepaliWords } from '../lib/money'
import type { Loan, LoanWitness, MemberPrivate, Profile, Witness } from '../lib/types'
import { SignatureImg } from '../components/SignaturePad'
import { Loading, TopBar } from '../components/ui'
import { Printer } from 'lucide-react'

/** The group's ऋण सम्झौता तथा कबुलियतनामा पत्र, filled in from the loan. Print or save as PDF. */
export default function Agreement() {
  const { id } = useParams()
  const T = useT()
  const { members } = useApp()
  const [loan, setLoan] = useState<Loan | null>(null)
  const [priv, setPriv] = useState<MemberPrivate | null>(null)
  const [wits, setWits] = useState<LoanWitness[]>([])
  useEffect(() => {
    supabase.from('loans').select('*').eq('id', id).maybeSingle().then(async ({ data }) => {
      setLoan(data as Loan)
      if (data) {
        const { data: p } = await supabase.from('member_private').select('*').eq('member_id', data.member_id).maybeSingle()
        setPriv(p as MemberPrivate)
        const { data: w } = await supabase.from('loan_witnesses').select('*').eq('loan_id', data.id).eq('status', 'signed').order('created_at')
        setWits((w as LoanWitness[]) ?? [])
      }
    })
  }, [id])
  if (!loan) return <><TopBar title="" back /><Loading /></>

  const b = members.find((m) => m.id === loan.member_id) as Profile | undefined
  const chair = members.find((m) => m.id === loan.chairman_id)
  const name = b?.full_name_np || b?.full_name || ''
  const amt = toNpDigits(new Intl.NumberFormat('en-IN').format(Number(loan.amount)))
  const due = formatBSNumeric(loan.due_on)
  const F = ({ v, w = 220 }: { v?: string | null; w?: number }) =>
    v ? <span className="fill">{v}</span> : <span className="fill" style={{ display: 'inline-block', minWidth: w }}>&nbsp;</span>
  // Witnesses who signed in the app come first; any typed in by the treasurer fill the rest.
  const appWs = wits.map((w) => {
    const p = members.find((m) => m.id === w.member_id)
    return { name: p?.full_name_np || p?.full_name || '', address: p?.permanent_address || p?.current_address || '', citizenship_no: '', signature: w.signature }
  })
  const typed = (loan.witnesses ?? []).filter((t) => !appWs.some((a) => a.name.trim() === (t.name || '').trim()))
  const ws: ((Witness & { signature?: string | null }) | undefined)[] = [0, 1, 2].map((i) => [...appWs, ...typed][i])

  return (
    <>
      <TopBar title={T('Loan agreement', 'ऋण सम्झौता')} back right={<button onClick={() => window.print()}><Printer className="i" size={16} aria-hidden="true" /> {T('Print / PDF', 'प्रिन्ट / PDF')}</button>} />
      <div className="page">
        <div className="alert small no-print">{T('Fields from the app are filled in. Blank lines are for handwriting. Use Print → "Save as PDF" to keep a copy.', 'एपमा भएका विवरण भरिएका छन्। खाली ठाउँ हातले भर्नुहोस्। प्रति राख्न Print → "Save as PDF" गर्नुहोस्।')}</div>
        <div className="paper">
          <h1>ऋण सम्झौता तथा कबुलियतनामा पत्र</h1>
          <p>
            लिखितम्: <F v={[name, b?.permanent_address].filter(Boolean).join(', ')} w={300} /> ले संयुक्त लगानी कोषबाट आपसी सहमति बमोजिम ऋण कर्जा
            प्राप्त गर्नका लागि निम्नलिखित सर्तहरू मन्जुर गरी यो पत्र मञ्जुरीनामा सहितको कबुलियतनामा लेखिदिनुभएको छ।
          </p>

          <h2>१. ऋण तथा धितो/सुरक्षणको विवरण</h2>
          <div>ऋणीको पूरा नाम: <F v={name} /></div>
          <div>नागरिकता नं. र जिल्ला: <F v={priv?.citizenship_no} w={140} /> / <F v={priv?.citizenship_district} w={100} /></div>
          <div>स्थायी ठेगाना: <F v={b?.permanent_address} /></div>
          <div>हालको ठेगाना: <F v={b?.current_address} /></div>
          <div>सम्पर्क मोबाइल नं.: <F v={b?.phone ? toNpDigits(b.phone) : null} /></div>
          <div>ऋण लिएको रकम (अक्षरमा): रु. <F v={`${amountInNepaliWords(Number(loan.amount))} मात्र`} /> (अङ्कमा रु. <F v={`${amt}/-`} w={90} />)</div>
          <div>ऋण लिएको मिति: <F v={loan.disbursed_on ? formatBSNumeric(loan.disbursed_on) : null} w={140} /></div>
          <div>ब्याज दर: <F v={`मासिक ${toNpDigits(loan.interest_pct_per_month)} प्रतिशत`} /> · भुक्तानी गर्नुपर्ने अन्तिम मिति: <F v={loan.due_on ? due : null} w={120} /></div>
          <div>म्याद नाघेमा थप हर्जाना ब्याज: <F v={`मासिक ${toNpDigits(loan.penalty_pct_per_month)} प्रतिशत`} /></div>
          <div>जमानी सदस्य: <F v={memberName(members, loan.guarantor_id, 'np')} /></div>

          <h2>२. सुरक्षण बापत बुझाएको खाली (Blank) चेकको विवरण</h2>
          <p>
            मैले माथि उल्लेखित ऋण रकमको सुरक्षण (ग्यारेन्टी) बापत मेरो आफ्नो नामको बैंक खाताबाट कोषलाई भुक्तानी हुने गरी देहाय
            बमोजिमको हस्ताक्षर गरिएको खाली चेक (Blank Cheque) यसै पत्रसाथ कोषमा बुझाएको छु।
          </p>
          <div>बैंकको नाम: <F v={loan.cheque_bank} /></div>
          <div>शाखा कार्यालय: <F v={loan.cheque_branch} /></div>
          <div>खातावालाको नाम: <F v={loan.cheque_account_name} /></div>
          <div>खाता नम्बर (A/C No.): <F v={loan.cheque_account_no ? toNpDigits(loan.cheque_account_no) : null} /></div>
          <div>चेक नम्बर (Cheque No.): <F v={loan.cheque_no ? toNpDigits(loan.cheque_no) : null} /></div>
          {loan.cheque_amount ? <div>चेकमा भरिएको रकम: <F v={`रु. ${toNpDigits(new Intl.NumberFormat('en-IN').format(Number(loan.cheque_amount)))}/-`} /></div> : null}

          <h2>३. सर्त तथा ब्यहोराहरू</h2>
          <p>
            मैले कोषबाट लिएको उक्त ऋण रकम कोषको नियम र आपसी सहमति बमोजिम तोकिएको समयभित्र भुक्तानी गर्नेछु। यदि मैले तोकिएको
            समयभित्र ऋणको साँवा तथा ब्याज भुक्तानी नगरेमा वा रकम भुक्तानी गर्न आलटाल गरेमा, कोषलाई यसै पत्रसाथ सुरक्षित राखिएको माथि
            उल्लेखित चेक नम्बर <F v={loan.cheque_no ? toNpDigits(loan.cheque_no) : null} w={140} /> को खाली चेकमा साँवा, ब्याज र हर्जाना समेतको कुल रकम भरी बैंकमा
            सटहीका लागि पेस गर्ने वा कानुनी प्रक्रिया अगाडि बढाउने पूर्ण अधिकार रहनेछ।
          </p>
          <p>
            उक्त चेक बैंकबाट भुक्तानी नभई 'चेक अनादर' (Cheque Bounce) भएको खण्डमा, विनिमय अधिकार पत्र ऐन, २०३४ तथा बैंकिङ कसूर
            तथा सजाय ऐन, २०६४ (संशोधन सहित) बमोजिम म ऋणी माथि कानुनी कारबाही चलाउन र सोही चेकको आधारमा रकम असुल उपर गर्न
            कोष पूर्ण रूपमा स्वतन्त्र रहनेछ। यसमा मेरो कुनै वारिस, हकदार वा आफ्नो तर्फबाट कुनै विरोध रहने छैन।
          </p>

          <h2>४. ऋणी र कोषको हस्ताक्षर</h2>
          <p>माथि लेखिएको ब्यहोरा ठीक साँचो हो, झुठा ठहरे कानुन बमोजिम सहुँला बुझाउँला भनी ऋणी र कोषका आधिकारिक प्रतिनिधिले आपसी सहमतिमा हस्ताक्षर गरेका छौँ।</p>
          <div className="sig">
            <div>
              <strong>ऋणीको हस्ताक्षर:</strong>
              <div>हस्ताक्षर: {loan.borrower_signature ? <SignatureImg src={loan.borrower_signature} label="ऋणीको हस्ताक्षर" /> : <F w={140} />}</div>
              <div>नाम: <F v={name} /></div>
              <div>मिति: <F v={loan.disbursed_on ? formatBSNumeric(loan.disbursed_on) : null} w={120} /></div>
              <div>औंठाको छाप:</div>
              <div className="thumbs"><div>दायाँ</div><div>बायाँ</div></div>
            </div>
            <div>
              <strong>संयुक्त लगानी कोषको तर्फबाट बुझिलिनेको हस्ताक्षर:</strong>
              <div>हस्ताक्षर: <F w={140} /></div>
              <div>नाम/पद: <F v={chair ? `${chair.full_name_np || chair.full_name} / ${roleName(chair.role, 'np')}` : null} /></div>
              <div>मिति: <F v={loan.disbursed_on ? formatBSNumeric(loan.disbursed_on) : null} w={120} /></div>
            </div>
          </div>

          <h2>५. साक्षीहरूको विवरण</h2>
          <p>यो सम्झौता र चेक हस्तान्तरण कार्य देहायका साक्षीहरूको रोहबरमा सम्पन्न भएको छ:</p>
          <div className="witness">
            {ws.map((w, i) => (
              <div key={i}>
                <strong>साक्षी नं. {toNpDigits(i + 1)}</strong>
                <div>नाम: <F v={w?.name} w={120} /></div>
                <div>ठेगाना: <F v={w?.address} w={110} /></div>
                <div>नागरिकता नं.: <F v={w?.citizenship_no ? toNpDigits(w.citizenship_no) : null} w={80} /></div>
                <div>हस्ताक्षर: {w?.signature ? <SignatureImg src={w.signature} label={`साक्षी ${i + 1} को हस्ताक्षर`} /> : <F w={100} />}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
