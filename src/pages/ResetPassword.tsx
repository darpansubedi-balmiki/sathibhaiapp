import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { Field, useAction } from '../components/ui'

export default function ResetPassword() {
  const T = useT()
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const { busy, error, run } = useAction()
  return (
    <div className="shell" style={{ paddingTop: 40 }}>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); run(async () => {
        const { error } = await supabase.auth.updateUser({ password: pw })
        if (error) throw error
        nav('/')
      }) }}>
        <h2>{T('Set a new password', 'नयाँ पासवर्ड राख्नुहोस्')}</h2>
        <Field label={T('New password', 'नयाँ पासवर्ड')}><input type="password" minLength={6} required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        {error && <div className="error">{error}</div>}
        <button className="btn" disabled={busy}>{T('Save', 'सेभ गर्नुहोस्')}</button>
      </form>
    </div>
  )
}
