import { useEffect } from 'react'
import { useApp, useT } from '../lib/app'
import { notify, supabase } from '../lib/supabase'

export default function Pending() {
  const T = useT()
  const { reload, session } = useApp()
  // Tell the chairman someone is waiting (sent once per account).
  useEffect(() => { if (session) notify('member_signed_up', session.user.id) }, [session?.user.id])
  return (
    <div className="shell" style={{ paddingTop: 60 }}>
      <div className="card stack center">
        <div style={{ fontSize: 40 }}>⏳</div>
        <h2>{T('Waiting for approval', 'स्वीकृतिको प्रतीक्षामा')}</h2>
        <p className="muted">{T('Your account is created. The chairman needs to approve it before you can see the fund.', 'तपाईंको खाता बन्यो। संयोजकले स्वीकृत गरेपछि कोषको विवरण हेर्न सक्नुहुन्छ।')}</p>
        <p className="small muted">{session?.user.email}</p>
        <button className="btn secondary" onClick={reload}>{T('Check again', 'फेरि जाँच गर्नुहोस्')}</button>
        <button className="btn ghost" onClick={() => supabase.auth.signOut()}>{T('Sign out', 'साइन आउट')}</button>
      </div>
    </div>
  )
}
