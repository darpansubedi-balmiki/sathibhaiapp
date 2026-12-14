import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useApp, useT } from './lib/app'
import { configured, supabase } from './lib/supabase'
import { Loading } from './components/ui'
import Login from './pages/Login'
import Pending from './pages/Pending'
import Home from './pages/Home'
import Members from './pages/Members'
import MemberDetail from './pages/MemberDetail'
import MyProfile from './pages/MyProfile'
import Contributions from './pages/Contributions'
import Loans from './pages/Loans'
import LoanDetail from './pages/LoanDetail'
import Agreement from './pages/Agreement'
import Meetings from './pages/Meetings'
import MeetingDetail from './pages/MeetingDetail'
import MeetingEdit from './pages/MeetingEdit'
import Notices from './pages/Notices'
import Inbox from './pages/Inbox'
import More from './pages/More'
import SettingsPage from './pages/Settings'
import ResetPassword from './pages/ResetPassword'

function Tabs() {
  const T = useT()
  const { me } = useApp()
  const [unread, setUnread] = useState(0)
  const loc = useLocation()
  useEffect(() => {
    if (!me) return
    supabase.from('inbox').select('id', { count: 'exact', head: true }).eq('read', false)
      .then(({ count }) => setUnread(count ?? 0))
  }, [me, loc.pathname])
  const tab = (to: string, ico: string, label: string, dot?: number) => (
    <NavLink to={to} end={to === '/'}>
      <span className="ico">{ico}</span>{label}{dot ? <span className="dot">{dot}</span> : null}
    </NavLink>
  )
  return (
    <nav className="tabs">
      {tab('/', '🏠', T('Home', 'गृह'))}
      {tab('/loans', '💰', T('Loans', 'ऋण'))}
      {tab('/meetings', '📅', T('Meetings', 'बैठक'))}
      {tab('/members', '👥', T('Members', 'सदस्य'))}
      {tab('/more', '☰', T('More', 'थप'), unread)}
    </nav>
  )
}

function isSecretKey(key: string) {
  if (key.startsWith('sb_secret_')) return true
  try { return /service_role/.test(atob((key.split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/'))) } catch { return false }
}

export default function App() {
  const { session, me, loading } = useApp()
  const loc = useLocation()

  if (!configured) {
    return (
      <div className="shell"><div className="page"><div className="card">
        <h2>Setup needed</h2>
        <p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to the environment, then rebuild. See SETUP.md.</p>
      </div></div></div>
    )
  }
  const key = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '')
  if (isSecretKey(key)) {
    return (
      <div className="shell"><div className="page"><div className="card alert red">
        <h2>Wrong Supabase key</h2>
        <p>VITE_SUPABASE_ANON_KEY contains the <b>secret</b> key. Put the <b>publishable</b> key (sb_publishable_…) there instead,
          put the secret key only in SUPABASE_SERVICE_ROLE_KEY, rotate the secret key in Supabase, and redeploy. See SETUP.md.</p>
      </div></div></div>
    )
  }
  if (loc.pathname === '/reset-password') return <ResetPassword />
  if (loading) return <Loading />
  if (!session) return <Login />
  if (!me || !me.active) return <Pending />

  return (
    <>
      <div className="shell">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/members" element={<Members />} />
          <Route path="/members/:id" element={<MemberDetail />} />
          <Route path="/profile" element={<MyProfile />} />
          <Route path="/contributions" element={<Contributions />} />
          <Route path="/loans" element={<Loans />} />
          <Route path="/loans/:id" element={<LoanDetail />} />
          <Route path="/loans/:id/agreement" element={<Agreement />} />
          <Route path="/meetings" element={<Meetings />} />
          <Route path="/meetings/new" element={<MeetingEdit />} />
          <Route path="/meetings/:id" element={<MeetingDetail />} />
          <Route path="/meetings/:id/edit" element={<MeetingEdit />} />
          <Route path="/notices" element={<Notices />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/more" element={<More />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </div>
      <Tabs />
    </>
  )
}
