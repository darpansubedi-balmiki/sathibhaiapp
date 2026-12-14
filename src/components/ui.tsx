import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fileUrl } from '../lib/supabase'
import { useApp, useT, roleName } from '../lib/app'
import { rs } from '../lib/money'
import { formatBS } from '../lib/bs'
import type { LoanStatus, Profile } from '../lib/types'

export function TopBar({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const nav = useNavigate()
  return (
    <div className="topbar">
      {back && <button className="back" onClick={() => nav(-1)} aria-label="Back">‹</button>}
      <div className="title">{title}</div>
      {right}
    </div>
  )
}

export function Money({ n }: { n: number | string | null | undefined }) {
  const { lang } = useApp()
  return <>{rs(n, lang)}</>
}

export function BSDate({ iso }: { iso: string | null | undefined }) {
  const { lang } = useApp()
  return <>{formatBS(iso, lang)}</>
}

export function Avatar({ p, size }: { p: Pick<Profile, 'photo_path' | 'full_name'> | null | undefined; size?: 'lg' }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { fileUrl('photos', p?.photo_path).then(setUrl) }, [p?.photo_path])
  const initials = (p?.full_name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  return <div className={`avatar ${size ?? ''}`}>{url ? <img src={url} alt="" /> : initials}</div>
}

export function RoleBadge({ p }: { p: Profile }) {
  const { lang } = useApp()
  if (p.role === 'member') return null
  return <span className="badge gold">{roleName(p.role, lang)}</span>
}

export function LoanStatusBadge({ s }: { s: LoanStatus }) {
  const T = useT()
  const map: Record<LoanStatus, [string, string, string]> = {
    requested: ['Requested', 'अनुरोध गरिएको', 'blue'],
    treasurer_ok: ['Treasurer OK', 'कोषाध्यक्षबाट सिफारिस', 'blue'],
    approved: ['Approved', 'स्वीकृत', 'gold'],
    disbursed: ['Active', 'चालु', ''],
    repaid: ['Repaid', 'चुक्ता', 'grey'],
    rejected: ['Rejected', 'अस्वीकृत', 'red'],
    cancelled: ['Cancelled', 'रद्द', 'grey'],
  }
  const [en, np, c] = map[s]
  return <span className={`badge ${c}`}>{T(en, np)}</span>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field">{label}{children}</label>
}

export function Loading() {
  const T = useT()
  return <div className="page"><div className="card muted center">{T('Loading…', 'लोड हुँदैछ…')}</div></div>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="muted small center" style={{ padding: 12 }}>{children}</div>
}

export function MemberRow({ p, right }: { p: Profile; right?: ReactNode }) {
  const { lang } = useApp()
  return (
    <Link to={`/members/${p.id}`} className="row" style={{ color: 'inherit' }}>
      <Avatar p={p} />
      <div className="grow">
        <div className="row" style={{ gap: 6 }}>
          <strong className="ellipsis">{(lang === 'np' && p.full_name_np) || p.full_name || p.email}</strong>
          <RoleBadge p={p} />
          {!p.active && <span className="badge red">{lang === 'np' ? 'स्वीकृति बाँकी' : 'Pending'}</span>}
        </div>
        <div className="muted small ellipsis">{p.phone || p.email}</div>
      </div>
      {right}
    </Link>
  )
}

/** Run an async action with a busy flag and an error message. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null)
    try { await fn() } catch (e: any) { setError(e?.message || String(e)) } finally { setBusy(false) }
  }
  return { busy, error, run, setError }
}

export function mapsLink(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}
