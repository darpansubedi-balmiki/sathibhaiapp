// POST /api/push  { event, id }  with the user's Supabase access token.
// The server re-reads the record and decides who to notify, so a client
// cannot send arbitrary messages to other members.
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { admin, idsByRole, activeMembers, npName, npRs, once, sendTo, type Msg } from './_lib.js'
import { formatDateTimeBS } from '../src/lib/bs.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  const token = (req.headers.authorization || '').replace(/^Bearer /, '')
  const { data: u } = await admin.auth.getUser(token)
  if (!u?.user) return res.status(401).json({ error: 'not signed in' })
  const { event, id } = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as { event: string; id: string }
  const { data: caller } = await admin.from('profiles').select('*').eq('id', u.user.id).maybeSingle()
  if (!caller) return res.status(403).json({ error: 'no profile' })
  const isMoney = caller.active && ['treasurer', 'chairman'].includes(caller.role)
  const isChair = caller.active && caller.role === 'chairman'

  const go = async (key: string | null, to: string[], msg: Msg) => {
    if (key && !(await once(key))) return res.json({ skipped: 'already sent' })
    const sent = await sendTo(to, msg)
    return res.json({ ok: true, recipients: to.length, pushed: sent })
  }
  const deny = () => res.status(403).json({ error: 'not allowed' })

  try {
    // ---- members ----
    if (event === 'member_signed_up') {
      if (id !== caller.id) return deny()
      return go(`signup:${id}`, await idsByRole('chairman'), {
        title: 'New member signed up', body: `${caller.full_name || caller.email} created an account. Please review and approve.`, url: `/members/${id}`,
      })
    }
    if (event === 'member_activated') {
      if (!isChair) return deny()
      return go(`activated:${id}`, [id], { title: 'Account approved', body: 'Welcome! You can now see the fund. Please complete your profile.', url: '/profile' })
    }
    if (event === 'contribution_recorded') {
      if (!isMoney) return deny()
      const { data: c } = await admin.from('contributions').select('*').eq('id', id).maybeSingle()
      if (!c) return deny()
      const what = c.kind === 'share' ? 'share payment' : 'monthly savings'
      return go(`contrib:${id}`, [c.member_id], { title: 'Payment recorded', body: `Your ${what} of ${npRs(c.amount)}${Number(c.late_fee) > 0 ? ` (late fee ${npRs(c.late_fee)})` : ''} was recorded.`, url: '/contributions' })
    }

    // ---- loans ----
    if (event.startsWith('loan_')) {
      const { data: l } = await admin.from('loans').select('*').eq('id', id).maybeSingle()
      if (!l) return deny()
      const { data: b } = await admin.from('profiles').select('full_name, full_name_np').eq('id', l.member_id).maybeSingle()
      const who = npName(b), amt = npRs(l.amount), url = `/loans/${id}`
      const treasurers = await idsByRole('treasurer')
      const chairs = await idsByRole('chairman')
      const need = (s: string) => l.status === s
      const { data: wits } = await admin.from('loan_witnesses').select('member_id, status').eq('loan_id', id)
      const ws = (wits ?? []) as { member_id: string; status: string }[]
      const { data: st } = await admin.from('settings').select('min_witnesses').eq('id', 1).maybeSingle()
      const ready = !!l.borrower_signature && !!l.cheque_photo_path && ws.filter((w) => w.status === 'signed').length >= Number(st?.min_witnesses ?? 2)
      const tellReady = async () => {
        if (ready && (await once(`loan_ready:${id}`))) {
          await sendTo([...treasurers, ...chairs].filter((x) => x !== l.member_id), { title: 'Loan request ready for review', body: `${who}'s request for ${amt} is signed by the borrower and witnesses.`, url })
        }
      }
      switch (event) {
        case 'loan_requested': {
          // Ask each witness to sign (once per witness), then tell the treasurer if it's already complete.
          if (caller.id !== l.member_id && !isMoney) return deny()
          if (!need('requested')) return deny()
          const ask: string[] = []
          for (const w of ws) if (w.status === 'pending' && (await once(`witness:${id}:${w.member_id}`))) ask.push(w.member_id)
          const pushed = ask.length ? await sendTo(ask, { title: 'Please sign as a witness', body: `${who} asked you to be a witness for a loan of ${amt}. Open the app to sign.`, url }) : 0
          await tellReady()
          return res.json({ ok: true, recipients: ask.length, pushed })
        }
        case 'loan_witness_signed': {
          const me = ws.find((w) => w.member_id === caller.id)
          if (!me || me.status !== 'signed') return deny()
          const k = await once(`witness_signed:${id}:${caller.id}`)
          if (k) await sendTo([l.member_id], { title: 'A witness signed', body: `${caller.full_name || 'A witness'} signed as witness for your loan request.`, url })
          await tellReady()
          return res.json({ ok: true })
        }
        case 'loan_witness_declined': {
          const me = ws.find((w) => w.member_id === caller.id)
          if (!me || me.status !== 'declined') return deny()
          return go(`witness_declined:${id}:${caller.id}`, [l.member_id], { title: 'A witness declined', body: `${caller.full_name || 'A witness'} can't be your witness. Choose someone else in the app.`, url })
        }
        case 'loan_cancelled':
          if (!need('cancelled')) return deny()
          return go(`${event}:${id}`, treasurers, { title: 'Loan request cancelled', body: `${who} cancelled the request for ${amt}.`, url })
        case 'loan_treasurer_ok':
          if (!isMoney || !need('treasurer_ok')) return deny()
          return go(`${event}:${id}`, [...chairs, l.member_id], { title: 'Loan recommended', body: `The treasurer recommended ${who}'s loan of ${amt}. Waiting for the chairman's approval.`, url })
        case 'loan_approved':
          if (!isChair || !need('approved')) return deny()
          return go(`${event}:${id}`, [l.member_id, ...treasurers], { title: 'Loan approved', body: `${who}'s loan of ${amt} is approved. Bring the cheque, a citizenship copy and 2 witnesses to collect it.`, url })
        case 'loan_rejected':
          if (!isMoney || !need('rejected')) return deny()
          return go(`${event}:${id}`, [l.member_id], { title: 'Loan request rejected', body: `Your loan request for ${amt} was rejected${l.rejection_reason ? `: ${l.rejection_reason}` : '.'}`, url })
        case 'loan_disbursed':
          if (!isMoney || !need('disbursed')) return deny()
          return go(`${event}:${id}`, [l.member_id, l.guarantor_id], { title: 'Loan handed over', body: `${who} received a loan of ${amt}. It must be repaid within 3 months.`, url })
        case 'loan_payment':
          if (!isMoney) return deny()
          return go(null, [l.member_id], { title: 'Loan repayment recorded', body: `A repayment was recorded on your loan. Open the app to see what is left.`, url })
        case 'loan_repaid':
          if (!isMoney || !need('repaid')) return deny()
          return go(`${event}:${id}`, [l.member_id, l.guarantor_id], { title: 'Loan fully repaid', body: `${who}'s loan of ${amt} is fully repaid. Thank you!`, url })
      }
      return deny()
    }

    // ---- meetings ----
    if (event.startsWith('meeting_') || event.startsWith('minutes_')) {
      if (!caller.active || !['secretary', 'chairman'].includes(caller.role)) return deny()
      const { data: m } = await admin.from('meetings').select('*').eq('id', id).maybeSingle()
      if (!m) return deny()
      const when = formatDateTimeBS(m.starts_at, 'en')
      const url = `/meetings/${id}`
      const all = (await activeMembers()).map((x) => x.id)
      switch (event) {
        case 'meeting_proposed':
          if (m.status !== 'proposed') return deny()
          return go(`${event}:${id}:${m.updated_at}`, await idsByRole('chairman'), { title: 'Meeting needs your approval', body: `${m.title}: ${when}, ${m.location_text}`, url })
        case 'meeting_approved':
          if (m.status !== 'approved') return deny()
          return go(`${event}:${id}:${m.updated_at}`, all, { title: `📅 ${m.title}`, body: `${when} · ${m.location_text}. Tap to say if you're coming.`, url, tag: `meeting-${id}` })
        case 'meeting_cancelled':
          if (m.status !== 'cancelled') return deny()
          return go(`${event}:${id}`, all, { title: `Meeting cancelled: ${m.title}`, body: `The meeting on ${when} has been cancelled.`, url, tag: `meeting-${id}` })
        case 'minutes_submitted':
          if (m.minutes_status !== 'submitted') return deny()
          return go(`${event}:${id}:${m.updated_at}`, await idsByRole('chairman'), { title: 'Minutes need your approval', body: `Minutes for ${m.title} are ready.`, url })
        case 'minutes_approved':
          if (m.minutes_status !== 'approved') return deny()
          return go(`${event}:${id}`, all, { title: 'Meeting decisions', body: `Minutes for ${m.title} were approved. Tap to read.`, url })
      }
      return deny()
    }

    // ---- QR payment receipts ----
    if (event === 'proof_submitted' || event === 'proof_rejected') {
      const { data: pr } = await admin.from('payment_proofs').select('*').eq('id', id).maybeSingle()
      if (!pr) return deny()
      if (event === 'proof_submitted') {
        if (pr.member_id !== caller.id || pr.status !== 'pending') return deny()
        return go(`${event}:${id}`, await idsByRole('treasurer', 'chairman'), { title: 'Payment receipt to check', body: `${npName(caller)} uploaded a receipt for ${npRs(pr.amount)}.`, url: '/contributions' })
      }
      if (!isMoney || pr.status !== 'rejected') return deny()
      return go(`${event}:${id}`, [pr.member_id], { title: 'Receipt not accepted', body: `Your payment receipt was not accepted${pr.reject_reason ? `: ${pr.reject_reason}` : '.'} Please check and upload again.`, url: '/' })
    }

    // ---- meeting reply: "can't attend" ----
    if (event === 'rsvp_no') {
      const { data: r } = await admin.from('meeting_rsvp').select('*').eq('meeting_id', id).eq('member_id', caller.id).maybeSingle()
      if (!r || r.response !== 'no') return deny()
      const { data: m } = await admin.from('meetings').select('title').eq('id', id).maybeSingle()
      return go(`${event}:${id}:${caller.id}:${r.responded_at}`, await idsByRole('secretary', 'chairman'), { title: `Can't attend: ${m?.title ?? 'meeting'}`, body: `${npName(caller)} won't attend${r.reason ? `: ${r.reason}` : '.'}`, url: `/meetings/${id}` })
    }

    if (event === 'notice') {
      if (!caller.active || !['secretary', 'chairman'].includes(caller.role)) return deny()
      const { data: n } = await admin.from('notices').select('*').eq('id', id).maybeSingle()
      if (!n) return deny()
      return go(`notice:${id}`, (await activeMembers()).map((x) => x.id), { title: `📢 ${n.title}`, body: n.body.slice(0, 180), url: '/notices' })
    }
    return res.status(400).json({ error: 'unknown event' })
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || String(e) })
  }
}
