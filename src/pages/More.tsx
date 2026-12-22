import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { roleName, useApp, useRoles, useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import { Avatar } from '../components/ui'
import { useTodo } from '../lib/todo'
import { ChartColumn, Bell, Megaphone, ReceiptText, Settings, UserRound } from 'lucide-react'

export default function More() {
  const T = useT()
  const { me, lang, setLang } = useApp()
  const roles = useRoles()
  const todo = useTodo()
  const [unread, setUnread] = useState(0)
  useEffect(() => { supabase.from('inbox').select('id', { count: 'exact', head: true }).eq('read', false).then(({ count }) => setUnread(count ?? 0)) }, [])
  const item = (to: string, ico: React.ReactNode, label: string, extra?: React.ReactNode) => (
    <Link to={to} className="row" style={{ color: 'inherit' }}><span style={{ width: 28, display: 'grid', placeItems: 'center', color: 'var(--green-2)' }}>{ico}</span><span className="grow">{label}</span>{extra}<span className="muted">›</span></Link>
  )
  return (
    <>
      <div className="topbar"><div className="title">{T('More', 'थप')}</div></div>
      <div className="page">
        <Link to="/profile" className="card row" style={{ color: 'inherit' }}>
          <Avatar p={me} />
          <div className="grow"><strong>{me?.full_name}</strong><div className="muted small">{roleName(me!.role, lang)} · {me?.email}</div></div>
          <span className="muted">›</span>
        </Link>
        <div className="card list">
          {item('/inbox', <Bell size={22} aria-hidden="true" />, T('Notifications', 'नोटिफिकेसन'), unread ? <span className="badge red">{unread}</span> : null)}
          {item('/notices', <Megaphone size={22} aria-hidden="true" />, T('Notices', 'सूचनाहरू'))}
          {item('/contributions', <ReceiptText size={22} aria-hidden="true" />, roles.canMoney ? T('Record payments', 'भुक्तानी दर्ता') : T('My payments', 'मेरो भुक्तानी'), todo.receipts ? <span className="badge red">{todo.receipts}</span> : null)}
          {item('/profile', <UserRound size={22} aria-hidden="true" />, T('My profile & documents', 'मेरो प्रोफाइल र कागजात'))}
          {roles.canMoney && item('/report', <ChartColumn size={22} aria-hidden="true" />, T('Fund report: collected and earned', 'कोष प्रतिवेदन: संकलन र आम्दानी'))}
          {roles.isChairman && item('/settings', <Settings size={22} aria-hidden="true" />, T('Fund settings', 'कोष सेटिङ'))}
        </div>
        <div className="card row between">
          <span>{T('Language', 'भाषा')}</span>
          <div className="seg" style={{ width: 180 }}>
            <button className={lang === 'np' ? 'on' : ''} onClick={() => setLang('np')}>नेपाली</button>
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
          </div>
        </div>
        <button className="btn secondary block" onClick={() => supabase.auth.signOut()}>{T('Sign out', 'साइन आउट')}</button>
      </div>
    </>
  )
}
