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
        title: 'नयाँ सदस्य दर्ता', body: `${npName(caller) || caller.email} ले खाता खोल्नुभयो। स्वीकृत गर्नुहोस्।`, url: `/members/${id}`,
      })
    }
    if (event === 'member_activated') {
      if (!isChair) return deny()
      return go(`activated:${id}`, [id], { title: 'खाता स्वीकृत भयो', body: 'स्वागत छ! अब तपाईं कोषको विवरण हेर्न सक्नुहुन्छ। आफ्नो प्रोफाइल भर्नुहोस्।', url: '/profile' })
    }
    if (event === 'contribution_recorded') {
      if (!isMoney) return deny()
      const { data: c } = await admin.from('contributions').select('*').eq('id', id).maybeSingle()
      if (!c) return deny()
      const what = c.kind === 'share' ? 'शेयर रकम' : 'मासिक बचत'
      return go(`contrib:${id}`, [c.member_id], { title: 'भुक्तानी दर्ता भयो', body: `तपाईंको ${what} ${npRs(c.amount)}${Number(c.late_fee) > 0 ? ` (ढिलाइ शुल्क ${npRs(c.late_fee)})` : ''} जम्मा भयो।`, url: '/contributions' })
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
      switch (event) {
        case 'loan_requested':
          if (caller.id !== l.member_id && !isMoney) return deny()
          if (!need('requested')) return deny()
          return go(`${event}:${id}`, [...treasurers, ...chairs], { title: 'नयाँ ऋण अनुरोध', body: `${who} ले ${amt} ऋण माग्नुभएको छ।`, url })
        case 'loan_cancelled':
          if (!need('cancelled')) return deny()
          return go(`${event}:${id}`, treasurers, { title: 'ऋण अनुरोध रद्द', body: `${who} ले ${amt} को अनुरोध रद्द गर्नुभयो।`, url })
        case 'loan_treasurer_ok':
          if (!isMoney || !need('treasurer_ok')) return deny()
          return go(`${event}:${id}`, [...chairs, l.member_id], { title: 'ऋण सिफारिस भयो', body: `${who} को ${amt} ऋण कोषाध्यक्षले सिफारिस गर्नुभयो। संयोजकको स्वीकृति बाँकी।`, url })
        case 'loan_approved':
          if (!isChair || !need('approved')) return deny()
          return go(`${event}:${id}`, [l.member_id, ...treasurers], { title: 'ऋण स्वीकृत भयो', body: `${who} को ${amt} ऋण स्वीकृत भयो। चेक, नागरिकता प्रतिलिपि र २ साक्षीसहित रकम लिन आउनुहोस्।`, url })
        case 'loan_rejected':
          if (!isMoney || !need('rejected')) return deny()
          return go(`${event}:${id}`, [l.member_id], { title: 'ऋण अनुरोध अस्वीकृत', body: `तपाईंको ${amt} ऋण अनुरोध अस्वीकृत भयो${l.rejection_reason ? `: ${l.rejection_reason}` : '।'}`, url })
        case 'loan_disbursed':
          if (!isMoney || !need('disbursed')) return deny()
          return go(`${event}:${id}`, [l.member_id, l.guarantor_id], { title: 'ऋण रकम दिइयो', body: `${who} लाई ${amt} ऋण दिइयो। ३ महिनाभित्र चुक्ता गर्नुपर्नेछ।`, url })
        case 'loan_payment':
          if (!isMoney) return deny()
          return go(null, [l.member_id], { title: 'ऋण भुक्तानी दर्ता भयो', body: `तपाईंको ऋणमा भुक्तानी दर्ता भयो। बाँकी हेर्न एप खोल्नुहोस्।`, url })
        case 'loan_repaid':
          if (!isMoney || !need('repaid')) return deny()
          return go(`${event}:${id}`, [l.member_id, l.guarantor_id], { title: 'ऋण चुक्ता भयो', body: `${who} को ${amt} ऋण पूरा चुक्ता भयो। धन्यवाद!`, url })
      }
      return deny()
    }

    // ---- meetings ----
    if (event.startsWith('meeting_') || event.startsWith('minutes_')) {
      if (!caller.active || !['secretary', 'chairman'].includes(caller.role)) return deny()
      const { data: m } = await admin.from('meetings').select('*').eq('id', id).maybeSingle()
      if (!m) return deny()
      const when = formatDateTimeBS(m.starts_at, 'np')
      const url = `/meetings/${id}`
      const all = (await activeMembers()).map((x) => x.id)
      switch (event) {
        case 'meeting_proposed':
          if (m.status !== 'proposed') return deny()
          return go(`${event}:${id}:${m.updated_at}`, await idsByRole('chairman'), { title: 'बैठक स्वीकृत गर्नुहोस्', body: `${m.title}: ${when}, ${m.location_text}`, url })
        case 'meeting_approved':
          if (m.status !== 'approved') return deny()
          return go(`${event}:${id}:${m.updated_at}`, all, { title: `📅 ${m.title}`, body: `${when} · ${m.location_text}`, url, tag: `meeting-${id}` })
        case 'meeting_cancelled':
          if (m.status !== 'cancelled') return deny()
          return go(`${event}:${id}`, all, { title: `बैठक रद्द: ${m.title}`, body: `${when} को बैठक रद्द गरिएको छ।`, url, tag: `meeting-${id}` })
        case 'minutes_submitted':
          if (m.minutes_status !== 'submitted') return deny()
          return go(`${event}:${id}:${m.updated_at}`, await idsByRole('chairman'), { title: 'माइन्युट स्वीकृत गर्नुहोस्', body: `${m.title} को माइन्युट तयार छ।`, url })
        case 'minutes_approved':
          if (m.minutes_status !== 'approved') return deny()
          return go(`${event}:${id}`, all, { title: 'बैठकको निर्णय', body: `${m.title} को माइन्युट स्वीकृत भयो। हेर्न थिच्नुहोस्।`, url })
      }
      return deny()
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
