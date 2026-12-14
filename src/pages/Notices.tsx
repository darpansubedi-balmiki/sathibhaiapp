import { useEffect, useState } from 'react'
import { memberName, useApp, useRoles, useT } from '../lib/app'
import { must, notify, supabase } from '../lib/supabase'
import type { Notice } from '../lib/types'
import { BSDate, Empty, Field, TopBar, useAction } from '../components/ui'

export default function Notices() {
  const T = useT()
  const { me, members, lang } = useApp()
  const roles = useRoles()
  const [rows, setRows] = useState<Notice[]>([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [open, setOpen] = useState(false)
  const { busy, error, run } = useAction()
  const load = () => supabase.from('notices').select('*').order('created_at', { ascending: false }).then(({ data }) => setRows((data as Notice[]) ?? []))
  useEffect(() => { load() }, [])
  return (
    <>
      <TopBar title={T('Notices', 'सूचनाहरू')} back right={roles.canMeetings && !open ? <button onClick={() => setOpen(true)}>+ {T('New', 'नयाँ')}</button> : null} />
      <div className="page">
        {open && (
          <form className="card form" onSubmit={(e) => { e.preventDefault(); run(async () => {
            const row = must(await supabase.from('notices').insert({ title, body, created_by: me!.id }).select('id').single())
            await notify('notice', row.id)
            setTitle(''); setBody(''); setOpen(false); load()
          }) }}>
            <Field label={T('Title', 'शीर्षक')}><input required value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label={T('Message', 'सन्देश')}><textarea required value={body} onChange={(e) => setBody(e.target.value)} /></Field>
            {error && <div className="error">{error}</div>}
            <div className="row"><button className="btn" disabled={busy}>{T('Send to all members', 'सबै सदस्यलाई पठाउनुहोस्')}</button><button type="button" className="btn ghost" onClick={() => setOpen(false)}>{T('Cancel', 'रद्द')}</button></div>
          </form>
        )}
        {rows.length === 0 ? <div className="card"><Empty>{T('No notices yet.', 'अहिलेसम्म सूचना छैन।')}</Empty></div> : rows.map((n) => (
          <div key={n.id} className="card stack">
            <div className="row between"><strong>{n.title}</strong><span className="muted small"><BSDate iso={n.created_at.slice(0, 10)} /></span></div>
            <div className="pre">{n.body}</div>
            <div className="muted small">— {memberName(members, n.created_by, lang)}</div>
            {roles.canMeetings && <button className="btn ghost sm" style={{ justifySelf: 'end' }} onClick={async () => { if (confirm(T('Delete this notice?', 'यो सूचना हटाउने?'))) { await supabase.from('notices').delete().eq('id', n.id); load() } }}>{T('Delete', 'हटाउनुहोस्')}</button>}
          </div>
        ))}
      </div>
    </>
  )
}
