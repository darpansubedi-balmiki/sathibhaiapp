import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { roleName, useRoles, useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { formatBSNumeric, formatDateTimeBS, toNpDigits } from '../lib/bs'
import { amountInNepaliWords } from '../lib/money'
import type { Loan, Role, Witness } from '../lib/types'
import { SignatureImg } from '../components/SignaturePad'
import { Empty, Loading, TopBar } from '../components/ui'
import { Lock, Printer } from 'lucide-react'

type SavedDoc = {
  loan: Loan
  borrower: { full_name: string; full_name_np: string | null; phone: string | null; permanent_address: string | null; current_address: string | null; citizenship_no: string | null; citizenship_district: string | null }
  guarantor: string | null
  chairman: { name: string; role: Role } | null
  witnesses: (Witness & { signature: string | null })[]
  generated_at: string
}

/** The saved ऋण सम्झौता तथा कबुलियतनामा पत्र for a loan. Only the treasurer can open it. Print or save as PDF. */
export default function Agreement() {
  const { id } = useParams()
  const T = useT()
  const roles = useRoles()
  const [doc, setDoc] = useState<SavedDoc | null | undefined>(undefined)
  useEffect(() => {
    supabase.from('loan_documents').select('data').eq('loan_id', id).maybeSingle().then(({ data }) => setDoc((data?.data as SavedDoc) ?? null))
  }, [id])
  if (doc === undefined) return <><TopBar title="" back /><Loading /></>
  if (!doc || !roles.isTreasurer) return (
    <><TopBar title={T('Loan agreement', 'ऋण सम्झौता')} back />
      <div className="page"><Empty><Lock className="i" size={18} aria-hidden="true" /> {T('Only the treasurer can open the saved agreement. It is saved when the chairman approves the loan.', 'सुरक्षित सम्झौता कोषाध्यक्षले मात्र खोल्न सक्नुहुन्छ। संयोजकले ऋण स्वीकृत गरेपछि यो सुरक्षित हुन्छ।')}</Empty></div></>
  )

  const loan = doc.loan
  const b = doc.borrower
  const priv = { citizenship_no: b.citizenship_no, citizenship_district: b.citizenship_district }
  const chair = doc.chairman
  const name = b.full_name_np || b.full_name || ''
  const amt = toNpDigits(new Intl.NumberFormat('en-IN').format(Number(loan.amount)))
  const due = formatBSNumeric(loan.due_on)
  const F = ({ v, w = 220 }: { v?: string | null; w?: number }) =>
    v ? <span className="fill">{v}</span> : <span className="fill" style={{ display: 'inline-block', minWidth: w }}>&nbsp;</span>
  // Witnesses who signed in the app come first; any typed in by the treasurer fill the rest.
  const appWs = doc.witnesses ?? []
  const typed = (loan.witnesses ?? []).filter((t) => !appWs.some((a) => a.name.trim() === (t.name || '').trim())).map((t) => ({ ...t, signature: null }))
  const ws = [0, 1, 2].map((i) => [...appWs, ...typed][i])

  return (
    <>
      <TopBar title={T('Loan agreement', 'ऋण सम्झौता')} back right={<button onClick={() => window.print()}><Printer className="i" size={16} aria-hidden="true" /> {T('Print / PDF', 'प्रिन्ट / PDF')}</button>} />
      <div className="page">
        <div className="alert small no-print">{T('Saved copy, filled in by the app on', 'एपले भरेर सुरक्षित गरेको प्रति, मिति')} {formatDateTimeBS(doc.generated_at, 'en')}. {T('Only the treasurer can see it. Use Print → "Save as PDF" to keep a file.', 'यो कोषाध्यक्षले मात्र देख्नुहुन्छ। फाइल राख्न Print → "Save as PDF" गर्नुहोस्।')}</div>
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
          <div>जमानी सदस्य: <F v={doc.guarantor} /></div>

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
              <div>नाम/पद: <F v={chair ? `${chair.name} / ${roleName(chair.role, 'np')}` : null} /></div>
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
