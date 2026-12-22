import { useEffect, useState } from 'react'
import { PenLine } from 'lucide-react'
import { useApp, useT } from '../lib/app'
import { must, supabase } from '../lib/supabase'
import { BSDate, useAction } from './ui'
import { SignaturePad, SignatureImg } from './SignaturePad'

/** The signed-in member's saved signature (null while loading, '' when none). */
export function useMySignature(): [string | null, (s: string) => void] {
  const { me } = useApp()
  const [sig, setSig] = useState<string | null>(null)
  useEffect(() => {
    if (!me) return
    supabase.from('member_private').select('signature').eq('member_id', me.id).maybeSingle()
      .then(({ data }) => setSig((data?.signature as string | null) ?? ''))
  }, [me?.id])
  return [sig, setSig]
}

/** Profile card: save, replace or remove your signature. */
export function MySignatureCard() {
  const T = useT()
  const { me } = useApp()
  const [saved, setSaved] = useMySignature()
  const [at, setAt] = useState<string | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const act = useAction()
  useEffect(() => {
    if (me) supabase.from('member_private').select('signature_updated_at').eq('member_id', me.id).maybeSingle().then(({ data }) => setAt(data?.signature_updated_at ?? null))
  }, [me?.id, saved])

  const store = (value: string | null) => act.run(async () => {
    must(await supabase.from('member_private').upsert({ member_id: me!.id, signature: value }))
    setSaved(value ?? ''); setDrawing(false); setDraft(null)
  })

  return (
    <div className="card stack">
      <h2><PenLine className="i" size={20} aria-hidden="true" /> {T('My signature', 'मेरो हस्ताक्षर')}</h2>
      <div className="muted small">{T('Saved here, you can sign loan requests and witness for others with one tap. Only you and the chairman can see it.', 'यहाँ सेभ गरेपछि ऋण अनुरोध र साक्षीमा एकै थिचाइमा हस्ताक्षर गर्न सकिन्छ। यो तपाईं र संयोजकले मात्र देख्नुहुन्छ।')}</div>
      {saved === null ? null : saved && !drawing ? (
        <>
          <SignatureImg src={saved} label={T('My saved signature', 'मेरो सेभ गरिएको हस्ताक्षर')} />
          {at && <div className="muted small">{T('Saved on', 'सेभ मिति')} <BSDate iso={at.slice(0, 10)} /></div>}
          <div className="row">
            <button className="btn secondary sm" onClick={() => setDrawing(true)}>{T('Change', 'बदल्नुहोस्')}</button>
            <button className="btn ghost sm" disabled={act.busy} onClick={() => confirm(T('Remove your saved signature?', 'सेभ गरिएको हस्ताक्षर हटाउने?')) && store(null)}>{T('Remove', 'हटाउनुहोस्')}</button>
          </div>
        </>
      ) : (
        <>
          <SignaturePad onChange={setDraft} />
          <div className="row">
            <button className="btn sm" disabled={act.busy || !draft} onClick={() => store(draft)}>{T('Save signature', 'हस्ताक्षर सेभ गर्नुहोस्')}</button>
            {saved && <button className="btn ghost sm" onClick={() => { setDrawing(false); setDraft(null) }}>{T('Cancel', 'रद्द')}</button>}
          </div>
        </>
      )}
      {act.error && <div className="error">{act.error}</div>}
    </div>
  )
}

/** For signing something: use the saved signature, or draw one now. Reports the chosen PNG, or null. */
export function SignChooser({ onChange }: { onChange: (png: string | null) => void }) {
  const T = useT()
  const [saved] = useMySignature()
  const [mode, setMode] = useState<'saved' | 'draw'>('saved')
  useEffect(() => { if (saved) onChange(mode === 'saved' ? saved : null) }, [saved, mode])
  if (saved === null) return null
  if (!saved) return (
    <>
      <SignaturePad onChange={onChange} />
      <div className="muted small">{T('Tip: save your signature in My profile to skip drawing next time.', 'सुझाव: अर्को पटक नकोर्न मेरो प्रोफाइलमा हस्ताक्षर सेभ गर्नुहोस्।')}</div>
    </>
  )
  return (
    <div className="stack">
      <div className="seg">
        <button type="button" className={mode === 'saved' ? 'on' : ''} onClick={() => setMode('saved')}>{T('My saved signature', 'सेभ गरिएको हस्ताक्षर')}</button>
        <button type="button" className={mode === 'draw' ? 'on' : ''} onClick={() => { setMode('draw'); onChange(null) }}>{T('Draw a new one', 'नयाँ कोर्नुहोस्')}</button>
      </div>
      {mode === 'saved' ? <div className="card flat"><SignatureImg src={saved} label={T('My saved signature', 'मेरो सेभ गरिएको हस्ताक्षर')} /></div> : <SignaturePad onChange={onChange} />}
    </div>
  )
}
