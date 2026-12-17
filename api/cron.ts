// Daily job (Vercel Cron, 8:00 AM Nepal time). Sends reminders and keeps
// the free Supabase project from pausing for inactivity.
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { admin, activeMembers, idsByRole, npName, npRs, once, sendTo } from './_lib.js'
import { adToBS, bsMonthDays, bsMonthName, daysBetween, formatDateTimeBS, monthlyDueDate, todayNepal } from '../src/lib/bs.js'
import { loanState } from '../src/lib/loanCalc.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Keep-alive: one tiny database query every day so the free Supabase
  // project is never paused for inactivity. Runs even if the reminders below
  // are not configured, and returns no data.
  const ping = await admin.from('settings').select('id', { head: true, count: 'exact' })
  const secret = process.env.CRON_SECRET
  if (!secret) return res.json({ keepAlive: !ping.error, note: 'CRON_SECRET not set, reminders skipped' })
  if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' })
  const log: string[] = []
  try {
    const today = todayNepal()
    const bs = adToBS(today)
    const monthDays = bsMonthDays(bs.y, bs.m)
    const members = await activeMembers()
    const all = members.map((m) => m.id)
    const { data: settings } = await admin.from('settings').select('*').eq('id', 1).single()

    // 1. Meeting reminders: 3 days before, 1 day before and on the day.
    const soon = new Date(Date.now() + 4 * 86400e3).toISOString()
    const { data: meetings } = await admin.from('meetings').select('*').eq('status', 'approved').gte('starts_at', new Date().toISOString()).lte('starts_at', soon)
    for (const m of meetings ?? []) {
      const d = daysBetween(today, todayNepal(new Date(m.starts_at)))
      if (![3, 1, 0].includes(d)) continue
      if (!(await once(`meeting_reminder:${m.id}:${m.starts_at}:${d}`))) continue
      const when = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`
      const { data: replies } = await admin.from('meeting_rsvp').select('member_id').eq('meeting_id', m.id)
      const replied = new Set((replies ?? []).map((r) => r.member_id))
      const body = `${formatDateTimeBS(m.starts_at, 'en')} · ${m.location_text}`
      await sendTo(all.filter((id) => replied.has(id)), { title: `📅 ${when}: ${m.title}`, body, url: `/meetings/${m.id}`, tag: `meeting-${m.id}` })
      await sendTo(all.filter((id) => !replied.has(id)), { title: `📅 ${when}: ${m.title}`, body: `${body}. Tap to say if you're coming.`, url: `/meetings/${m.id}`, tag: `meeting-${m.id}` })
      log.push(`meeting ${m.id} d-${d}`)
    }

    // 2. Secretary: start and end of each Nepali month.
    let secretaries = await idsByRole('secretary')
    if (!secretaries.length) secretaries = await idsByRole('chairman')
    const monthName = bsMonthName(bs.m, 'en')
    if (bs.d === 1 && (await once(`month_start:${bs.y}-${bs.m}`))) {
      await sendTo(secretaries, { title: `${monthName} has started`, body: `Set this month's meeting date, time and place and notify members.`, url: '/meetings/new' })
      log.push('month start')
    }
    if (bs.d === monthDays - 2 && (await once(`month_end:${bs.y}-${bs.m}`))) {
      await sendTo(secretaries, { title: `${monthName} is ending soon`, body: `3 days left this month. If the meeting hasn't happened, schedule it, and set next month's meeting.`, url: '/meetings' })
      log.push('month end')
    }

    // 3. Monthly savings: 1 week before the due day, on the day, then the day after
    //    and every week while still unpaid (with the late fee so far).
    if (settings) {
      const due = monthlyDueDate(bs.y, bs.m, settings.due_day_bs)
      const d = daysBetween(today, due)
      const lateDays = -d
      const remind = d === 7 || d === 0 || (lateDays > 0 && lateDays % 7 === 1)
      if (remind && (await once(`contrib_due:${bs.y}-${bs.m}:${d}`))) {
        const { data: paid } = await admin.from('contributions').select('member_id').eq('kind', 'monthly').eq('bs_year', bs.y).eq('bs_month', bs.m)
        const { data: pending } = await admin.from('payment_proofs').select('member_id').eq('bs_year', bs.y).eq('bs_month', bs.m).eq('status', 'pending')
        const done = new Set([...(paid ?? []), ...(pending ?? [])].map((p) => p.member_id))
        const unpaid = all.filter((id) => !done.has(id))
        const amt = npRs(settings.monthly_amount)
        const msg = d === 7
          ? { title: 'Monthly collection is coming', body: `${amt} for ${monthName} is due by ${monthName} ${settings.due_day_bs}. Pay with the QR in the app and upload the receipt.` }
          : d === 0
          ? { title: 'Monthly savings due today', body: `Please pay ${amt} for ${monthName} today with the QR in the app.${settings.late_fees_enabled ? ` From tomorrow the late fee is ${npRs(settings.late_fee_per_day)} per day.` : ''}` }
          : { title: `Late payment: ${lateDays} day${lateDays === 1 ? '' : 's'}`, body: `Your ${amt} for ${monthName} is late.${settings.late_fees_enabled ? ` Late fee so far: ${npRs(lateDays * Number(settings.late_fee_per_day))}.` : ''} Please pay and upload the receipt.` }
        await sendTo(unpaid, { ...msg, url: '/' })
        log.push(`contrib d${d} -> ${unpaid.length}`)
      }
    }

    // 4. Loans: 7 days, 1 day, due day; then weekly while overdue.
    const { data: loans } = await admin.from('loans').select('*').eq('status', 'disbursed')
    const treasurers = await idsByRole('treasurer')
    for (const l of loans ?? []) {
      if (!l.due_on) continue
      const d = daysBetween(today, l.due_on)
      const overdue = d < 0 && (-d) % 7 === 1
      if (![7, 1, 0].includes(d) && !overdue) continue
      if (!(await once(`loan_due:${l.id}:${d}`))) continue
      const { data: pays } = await admin.from('loan_payments').select('*').eq('loan_id', l.id)
      const st = loanState(l, pays ?? [], today)
      const { data: b } = await admin.from('profiles').select('full_name, full_name_np').eq('id', l.member_id).maybeSingle()
      if (d >= 0) {
        await sendTo([l.member_id], { title: d === 0 ? 'Loan due today' : `Loan due in ${d} day${d === 1 ? '' : 's'}`, body: `Amount to pay now: ${npRs(st.totalDue)}`, url: `/loans/${l.id}` })
      } else {
        await sendTo([l.member_id], { title: `Loan overdue by ${-d} days`, body: `Penalty interest is being added. Amount to pay now: ${npRs(st.totalDue)}`, url: `/loans/${l.id}` })
        await sendTo(treasurers, { title: 'Overdue loan', body: `${npName(b)}: ${-d} days late, ${npRs(st.totalDue)} outstanding`, url: `/loans/${l.id}` })
      }
      log.push(`loan ${l.id} d${d}`)
    }

    // 5. Remind the chairman about sign-ups waiting for approval (once a day).
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('active', false)
    if ((count ?? 0) > 0 && (await once(`pending_members:${today}`))) {
      await sendTo(await idsByRole('chairman'), { title: 'New members waiting for approval', body: `${count} waiting for your approval.`, url: '/members' })
      log.push('pending members')
    }

    return res.json({ ok: true, today, bs, log })
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || String(e), log })
  }
}
