// Daily job (Vercel Cron, 8:00 AM Nepal time). Sends reminders and keeps
// the free Supabase project from pausing for inactivity.
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { admin, activeMembers, idsByRole, npDigits, npName, npRs, once, sendTo } from './_lib.js'
import { adToBS, bsMonthDays, bsMonthName, daysBetween, formatDateTimeBS, monthlyDueDate, todayNepal } from '../src/lib/bs.js'
import { loanState } from '../src/lib/loanCalc.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' })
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
      const when = d === 0 ? 'आज' : d === 1 ? 'भोलि' : `${npDigits(d)} दिनपछि`
      await sendTo(all, { title: `📅 ${when} बैठक: ${m.title}`, body: `${formatDateTimeBS(m.starts_at, 'np')} · ${m.location_text}`, url: `/meetings/${m.id}`, tag: `meeting-${m.id}` })
      log.push(`meeting ${m.id} d-${d}`)
    }

    // 2. Secretary: start and end of each Nepali month.
    let secretaries = await idsByRole('secretary')
    if (!secretaries.length) secretaries = await idsByRole('chairman')
    const monthName = bsMonthName(bs.m, 'np')
    if (bs.d === 1 && (await once(`month_start:${bs.y}-${bs.m}`))) {
      await sendTo(secretaries, { title: `${monthName} महिना सुरु भयो`, body: `यो महिनाको बैठकको मिति, समय र स्थान तय गरी सूचना दिनुहोस्।`, url: '/meetings/new' })
      log.push('month start')
    }
    if (bs.d === monthDays - 2 && (await once(`month_end:${bs.y}-${bs.m}`))) {
      await sendTo(secretaries, { title: `${monthName} महिना सकिँदैछ`, body: `महिना सकिन ३ दिन बाँकी। बैठक भएको छैन भने तय गर्नुहोस्, र अर्को महिनाको बैठक तय गर्नुहोस्।`, url: '/meetings' })
      log.push('month end')
    }

    // 3. Monthly savings due: 3 days before and on the due day, to those who haven't paid.
    if (settings) {
      const due = monthlyDueDate(bs.y, bs.m, settings.due_day_bs)
      const d = daysBetween(today, due)
      if ((d === 3 || d === 0) && (await once(`contrib_due:${bs.y}-${bs.m}:${d}`))) {
        const { data: paid } = await admin.from('contributions').select('member_id').eq('kind', 'monthly').eq('bs_year', bs.y).eq('bs_month', bs.m)
        const paidSet = new Set((paid ?? []).map((p) => p.member_id))
        const unpaid = all.filter((id) => !paidSet.has(id))
        await sendTo(unpaid, { title: d === 0 ? 'आज मासिक बचत बुझाउने अन्तिम दिन' : 'मासिक बचत सम्झना', body: `${monthName} को ${npRs(settings.monthly_amount)} ${d === 0 ? 'आज' : '३ दिनभित्र'} बुझाउनुहोस्।${settings.late_fees_enabled ? ` ढिलो भए प्रतिदिन ${npRs(settings.late_fee_per_day)} शुल्क लाग्छ।` : ''}`, url: '/contributions' })
        log.push(`contrib due d-${d} -> ${unpaid.length}`)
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
        await sendTo([l.member_id], { title: d === 0 ? 'आज ऋण चुक्ता गर्ने अन्तिम दिन' : `ऋणको म्याद ${npDigits(d)} दिन बाँकी`, body: `हालसम्म तिर्नुपर्ने: ${npRs(st.totalDue)}`, url: `/loans/${l.id}` })
      } else {
        await sendTo([l.member_id], { title: `ऋणको म्याद ${npDigits(-d)} दिन नाघ्यो`, body: `हर्जाना ब्याज थपिँदैछ। हाल तिर्नुपर्ने: ${npRs(st.totalDue)}`, url: `/loans/${l.id}` })
        await sendTo(treasurers, { title: 'म्याद नाघेको ऋण', body: `${npName(b)}: ${npDigits(-d)} दिन ढिलो, बाँकी ${npRs(st.totalDue)}`, url: `/loans/${l.id}` })
      }
      log.push(`loan ${l.id} d${d}`)
    }

    // 5. Remind the chairman about sign-ups waiting for approval (once a day).
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('active', false)
    if ((count ?? 0) > 0 && (await once(`pending_members:${today}`))) {
      await sendTo(await idsByRole('chairman'), { title: 'नयाँ सदस्य स्वीकृति बाँकी', body: `${npDigits(count!)} जना स्वीकृतिको प्रतीक्षामा।`, url: '/members' })
      log.push('pending members')
    }

    return res.json({ ok: true, today, bs, log })
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || String(e), log })
  }
}
