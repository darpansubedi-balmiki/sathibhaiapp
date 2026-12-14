import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../lib/app'
import { supabase } from '../lib/supabase'
import type { InboxItem } from '../lib/types'
import { BSDate, Empty, TopBar } from '../components/ui'

export default function Inbox() {
  const T = useT()
  const [rows, setRows] = useState<InboxItem[]>([])
  useEffect(() => {
    supabase.from('inbox').select('*').order('created_at', { ascending: false }).limit(100).then(({ data }) => {
      setRows((data as InboxItem[]) ?? [])
      supabase.from('inbox').update({ read: true }).eq('read', false).then(() => {})
    })
  }, [])
  return (
    <>
      <TopBar title={T('Notifications', 'सूचनाहरू (नोटिफिकेसन)')} back />
      <div className="page">
        <div className="card">
          {rows.length === 0 ? <Empty>{T('Nothing yet.', 'केही छैन।')}</Empty> : (
            <div className="list">
              {rows.map((r) => {
                const inner = <>
                  <div className="row between"><strong style={{ fontWeight: r.read ? 500 : 700 }}>{!r.read && '• '}{r.title}</strong><span className="muted small"><BSDate iso={r.created_at.slice(0, 10)} /></span></div>
                  <div className="small muted">{r.body}</div>
                </>
                return r.url ? <Link key={r.id} to={r.url} style={{ color: 'inherit', display: 'block' }}>{inner}</Link> : <div key={r.id}>{inner}</div>
              })}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
