import { useState } from 'react'
import { useApp, useT } from '../lib/app'
import { notify, supabase } from '../lib/supabase'
import { Field, useAction } from '../components/ui'

export default function Login() {
  const T = useT()
  const { lang, setLang } = useApp()
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const { busy, error, run } = useAction()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    run(async () => {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw new Error(T('Wrong email or password.', 'इमेल वा पासवर्ड मिलेन।'))
      } else if (mode === 'up') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: location.origin } })
        if (error) throw error
        if (data.user) await notify('member_signed_up', data.user.id)
        if (!data.session) setMsg(T('Check your email and click the link to confirm, then sign in.', 'इमेलमा आएको लिङ्क थिचेर पुष्टि गर्नुहोस्, अनि साइन इन गर्नुहोस्।'))
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/reset-password' })
        if (error) throw error
        setMsg(T('A reset link was sent to your email.', 'पासवर्ड रिसेट लिङ्क इमेलमा पठाइयो।'))
      }
    })
  }

  return (
    <div className="shell" style={{ paddingTop: 40 }}>
      <div className="page">
        <div className="center">
          <img src="/icon-192.png" alt="" width={84} height={84} style={{ borderRadius: 20 }} />
          <h1 style={{ marginTop: 10 }}>{T('Sathi Bhai Investment', 'साथी भाइ इन्भेष्टमेन्ट')}</h1>
          <p className="muted">{T('Friends’ fund, Jhapa', 'सामूहिक लगानी कोष, झापा')}</p>
        </div>
        <form className="card form" onSubmit={submit}>
          <div className="seg">
            <button type="button" className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>{T('Sign in', 'साइन इन')}</button>
            <button type="button" className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>{T('New member', 'नयाँ सदस्य')}</button>
          </div>
          {mode === 'up' && (
            <Field label={T('Full name', 'पूरा नाम')}><input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></Field>
          )}
          <Field label={T('Email', 'इमेल')}><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
          {mode !== 'forgot' && (
            <Field label={T('Password', 'पासवर्ड')}><input required type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></Field>
          )}
          {error && <div className="error">{error}</div>}
          {msg && <div className="alert green">{msg}</div>}
          <button className="btn block" disabled={busy}>
            {mode === 'in' ? T('Sign in', 'साइन इन') : mode === 'up' ? T('Create account', 'खाता बनाउनुहोस्') : T('Send reset link', 'रिसेट लिङ्क पठाउनुहोस्')}
          </button>
          {mode === 'up' && <div className="muted small">{T('The chairman approves new accounts before they can see the fund.', 'नयाँ खाता संयोजकले स्वीकृत गरेपछि मात्र कोषको विवरण देखिन्छ।')}</div>}
          <div className="row between">
            <button type="button" className="btn ghost sm" onClick={() => setMode(mode === 'forgot' ? 'in' : 'forgot')}>
              {mode === 'forgot' ? T('Back to sign in', 'साइन इनमा फर्कनुहोस्') : T('Forgot password?', 'पासवर्ड बिर्सनुभयो?')}
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setLang(lang === 'np' ? 'en' : 'np')}>{lang === 'np' ? 'English' : 'नेपाली'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
