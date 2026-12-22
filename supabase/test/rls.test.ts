// Runs schema.sql in an in-memory Postgres (PGlite) and checks the
// permission rules: who can see and change what.
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const dir = resolve(__dirname, '..')
const db = new PGlite()

const ids = {
  chair: '00000000-0000-0000-0000-000000000001',
  treas: '00000000-0000-0000-0000-000000000002',
  sec: '00000000-0000-0000-0000-000000000003',
  ram: '00000000-0000-0000-0000-000000000004',
  sita: '00000000-0000-0000-0000-000000000005',
  newbie: '00000000-0000-0000-0000-000000000006',
}

async function as<T = any>(uid: string | null, sql: string, params: any[] = []) {
  await db.exec('reset role')
  await db.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
  await db.exec('set role authenticated')
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec('reset role')
  }
}
const admin = async (sql: string, params: any[] = []) => {
  await db.exec('reset role')
  await db.query(`select set_config('test.uid', '', false)`)
  return (await db.query<any>(sql, params)).rows
}

beforeAll(async () => {
  await db.exec(readFileSync(resolve(dir, 'test/stubs.sql'), 'utf8'))
  const schema = readFileSync(resolve(dir, 'schema.sql'), 'utf8').replace(/create extension[^;]*;/, '')
  await db.exec(schema)
  for (const f of readdirSync(resolve(dir, 'migrations')).sort()) await db.exec(readFileSync(resolve(dir, 'migrations', f), 'utf8'))
  // schema.sql grants the public tables itself; storage is granted by Supabase.
  await db.exec(`grant select, insert, update, delete on all tables in schema storage to authenticated;`)
  for (const [k, id] of Object.entries(ids)) {
    await admin(`insert into auth.users (id, email) values ($1, $2)`, [id, `${k}@x.np`])
  }
  await admin(`update profiles set active = true where id <> $1`, [ids.newbie])
  await admin(`update profiles set role = 'treasurer' where id = $1`, [ids.treas])
  await admin(`update profiles set role = 'secretary' where id = $1`, [ids.sec])
})

describe('sign-up', () => {
  it('first person becomes active chairman, later sign-ups wait for approval', async () => {
    const rows = await admin(`select id, role, active from profiles order by id`)
    expect(rows[0]).toMatchObject({ role: 'chairman', active: true })
    expect(rows.find((r: any) => r.id === ids.newbie)).toMatchObject({ role: 'member', active: false })
  })
  it('an inactive account sees only itself and no totals', async () => {
    expect((await as(ids.newbie, 'select id from profiles')).length).toBe(1)
    expect((await as(ids.newbie, 'select fund_summary() as s'))[0].s).toBeNull()
  })
  it('a member cannot promote themselves', async () => {
    await expect(as(ids.ram, `update profiles set role = 'chairman' where id = $1`, [ids.ram])).rejects.toThrow()
  })
  it('the chairman can activate and assign roles', async () => {
    await as(ids.chair, `update profiles set active = true where id = $1`, [ids.newbie])
    expect((await admin(`select active from profiles where id = $1`, [ids.newbie]))[0].active).toBe(true)
  })
  it('the last chairman cannot step down', async () => {
    await expect(as(ids.chair, `update profiles set role = 'member' where id = $1`, [ids.chair])).rejects.toThrow(/chairman first/)
  })
})

describe('private documents', () => {
  it('only the member and the chairman see citizenship details', async () => {
    await as(ids.ram, `update member_private set citizenship_no = '12-34' where member_id = $1`, [ids.ram])
    expect(await as(ids.ram, `select citizenship_no from member_private where member_id = $1`, [ids.ram])).toHaveLength(1)
    expect(await as(ids.chair, `select citizenship_no from member_private where member_id = $1`, [ids.ram])).toHaveLength(1)
    expect(await as(ids.treas, `select citizenship_no from member_private where member_id = $1`, [ids.ram])).toHaveLength(0)
    expect(await as(ids.sec, `select citizenship_no from member_private where member_id = $1`, [ids.ram])).toHaveLength(0)
    expect(await as(ids.sita, `select citizenship_no from member_private where member_id = $1`, [ids.ram])).toHaveLength(0)
  })
  it('scans in storage follow the same rule', async () => {
    await admin(`insert into storage.objects (bucket_id, name) values ('private-docs', $1)`, [`${ids.ram}/citizenship-front.jpg`])
    const q = `select name from storage.objects where bucket_id = 'private-docs'`
    expect(await as(ids.ram, q)).toHaveLength(1)
    expect(await as(ids.chair, q)).toHaveLength(1)
    expect(await as(ids.treas, q)).toHaveLength(0)
    expect(await as(ids.sita, q)).toHaveLength(0)
  })
})

describe('contributions', () => {
  it('only treasurer or chairman can record payments', async () => {
    await expect(as(ids.ram, `insert into contributions (member_id, kind, amount) values ($1, 'share', 10000)`, [ids.ram])).rejects.toThrow()
    await as(ids.treas, `insert into contributions (member_id, kind, amount) values ($1, 'share', 10000)`, [ids.ram])
    await as(ids.treas, `insert into contributions (member_id, kind, bs_year, bs_month, amount, late_fee) values ($1, 'monthly', 2083, 8, 2000, 150)`, [ids.sita])
  })
  it('members see only their own payments but everyone sees totals', async () => {
    expect(await as(ids.ram, `select * from contributions`)).toHaveLength(1)
    expect(await as(ids.sec, `select * from contributions`)).toHaveLength(2)
    const s = (await as(ids.sita, `select fund_summary() as s`))[0].s
    expect(Number(s.shares)).toBe(10000)
    expect(Number(s.late_fees)).toBe(150)
  })
  it('a month cannot be paid twice', async () => {
    await expect(as(ids.treas, `insert into contributions (member_id, kind, bs_year, bs_month, amount) values ($1, 'monthly', 2083, 8, 2000)`, [ids.sita])).rejects.toThrow()
  })
})

describe('loans', () => {
  let loanId = ''
  it('checks the amount range and guarantor', async () => {
    await expect(as(ids.ram, `insert into loans (member_id, amount, guarantor_id) values ($1, 5000, $2)`, [ids.ram, ids.sita])).rejects.toThrow(/between/)
    await expect(as(ids.ram, `insert into loans (member_id, amount, guarantor_id) values ($1, 50000, $1)`, [ids.ram])).rejects.toThrow(/guarantor/)
  })
  it('copies rates from settings', async () => {
    const r = await as(ids.ram, `insert into loans (member_id, amount, guarantor_id, interest_pct_per_month, penalty_pct_per_month, term_months)
                                 values ($1, 50000, $2, 1, 0, 12) returning *`, [ids.ram, ids.sita])
    loanId = r[0].id
    expect(Number(r[0].interest_pct_per_month)).toBe(9)
    expect(r[0].term_months).toBe(3)
  })
  it('allows only one open loan per member', async () => {
    await expect(as(ids.ram, `insert into loans (member_id, amount, guarantor_id, interest_pct_per_month, penalty_pct_per_month, term_months) values ($1, 20000, $2, 9, 3, 3)`, [ids.ram, ids.sita])).rejects.toThrow(/current loan/)
  })
  it('the guarantor can see it, other members cannot', async () => {
    expect(await as(ids.sita, `select id from loans`)).toHaveLength(1)
    expect(await as(ids.newbie, `select id from loans`)).toHaveLength(0)
  })
  it('chairman cannot approve before the treasurer', async () => {
    await expect(as(ids.chair, `update loans set status = 'approved' where id = $1`, [loanId])).rejects.toThrow(/not allowed/)
  })
  it('borrower cannot approve their own loan', async () => {
    await expect(as(ids.ram, `update loans set status = 'treasurer_ok' where id = $1`, [loanId])).rejects.toThrow()
  })
  it('treasurer must wait for the borrower signature, cheque photo and 2 witness signatures', async () => {
    await expect(as(ids.treas, `update loans set status = 'treasurer_ok' where id = $1`, [loanId])).rejects.toThrow(/not signed/)
    const sig = 'data:image/png;base64,iVBORw0KGgo='
    // only the borrower can sign the request
    await expect(as(ids.treas, `update loans set borrower_signature = $2 where id = $1`, [loanId, sig])).rejects.toThrow(/borrower/)
    const b = await as(ids.ram, `update loans set borrower_signature = $2, cheque_photo_path = $3 where id = $1 returning borrower_signed_at`, [loanId, sig, `${ids.ram}/cheque.jpg`])
    expect(b[0].borrower_signed_at).not.toBeNull()
    await expect(as(ids.treas, `update loans set status = 'treasurer_ok' where id = $1`, [loanId])).rejects.toThrow(/witnesses/)
    // witnesses: not self, not the guarantor, not someone else's loan
    await expect(as(ids.ram, `insert into loan_witnesses (loan_id, member_id) values ($1, $2)`, [loanId, ids.ram])).rejects.toThrow(/own witness/)
    await expect(as(ids.ram, `insert into loan_witnesses (loan_id, member_id) values ($1, $2)`, [loanId, ids.sita])).rejects.toThrow(/guarantor/)
    await expect(as(ids.sec, `insert into loan_witnesses (loan_id, member_id) values ($1, $2)`, [loanId, ids.sec])).rejects.toThrow()
    await as(ids.ram, `insert into loan_witnesses (loan_id, member_id, status, signature) values ($1, $2, 'signed', 'x'), ($1, $3, 'pending', null)`, [loanId, ids.sec, ids.chair])
    expect((await admin(`select status from loan_witnesses where loan_id = $1`, [loanId])).map((x: any) => x.status)).toEqual(['pending', 'pending'])
    // a witness can read the loan, and only they can sign their own row
    expect(await as(ids.sec, `select id from loans where id = $1`, [loanId])).toHaveLength(1)
    await as(ids.ram, `update loan_witnesses set status = 'signed', signature = $2 where loan_id = $1 and member_id = $3`, [loanId, sig, ids.sec])
    expect((await admin(`select status from loan_witnesses where member_id = $1`, [ids.sec]))[0].status).toBe('pending')
    await expect(as(ids.sec, `update loan_witnesses set status = 'signed' where loan_id = $1 and member_id = $2`, [loanId, ids.sec])).rejects.toThrow(/sign first/)
    await as(ids.sec, `update loan_witnesses set status = 'signed', signature = $2 where loan_id = $1 and member_id = $3`, [loanId, sig, ids.sec])
    await expect(as(ids.sec, `update loan_witnesses set status = 'declined' where loan_id = $1 and member_id = $2`, [loanId, ids.sec])).rejects.toThrow(/Already signed/)
    await expect(as(ids.ram, `delete from loan_witnesses where loan_id = $1 and member_id = $2`, [loanId, ids.sec])).rejects.toThrow(/signed/)
    await expect(as(ids.ram, `update loans set amount = 60000 where id = $1`, [loanId])).rejects.toThrow(/amount/)
    await expect(as(ids.treas, `update loans set status = 'treasurer_ok' where id = $1`, [loanId])).rejects.toThrow(/witnesses/)
    await as(ids.chair, `update loan_witnesses set status = 'signed', signature = $2 where loan_id = $1 and member_id = $3`, [loanId, sig, ids.chair])
  })
  it('treasurer OK, then chairman approves', async () => {
    await as(ids.treas, `update loans set status = 'treasurer_ok' where id = $1`, [loanId])
    await expect(as(ids.treas, `update loans set status = 'approved' where id = $1`, [loanId])).rejects.toThrow()
    await as(ids.chair, `update loans set status = 'approved' where id = $1`, [loanId])
  })
  it('money cannot go out without the cheque details; witnesses are locked after the request', async () => {
    await expect(as(ids.treas, `update loans set status = 'disbursed' where id = $1`, [loanId])).rejects.toThrow(/cheque/)
    await expect(as(ids.sec, `insert into loan_witnesses (loan_id, member_id) values ($1, $2)`, [loanId, ids.treas])).rejects.toThrow()
    const r = await as(ids.treas, `update loans set status = 'disbursed', cheque_bank = 'NIC Asia', cheque_no = '123',
      witnesses = '[{"name":"A"},{"name":"B"}]', disbursed_on = '2026-12-01' where id = $1 returning due_on`, [loanId])
    expect(new Date(r[0].due_on).toISOString().slice(0, 10)).toBe('2027-03-01')
  })
  it('summary shows money lent', async () => {
    const s = (await as(ids.ram, `select fund_summary() as s`))[0].s
    expect(Number(s.lent_total)).toBe(50000)
    expect(Number(s.active_loans)).toBe(1)
  })
})

describe('meetings', () => {
  let mId = ''
  it('members cannot create meetings', async () => {
    await expect(as(ids.ram, `insert into meetings (title, starts_at, location_text) values ('x', now(), 'y')`)).rejects.toThrow()
  })
  it('secretary proposes, cannot approve; chairman approves', async () => {
    const r = await as(ids.sec, `insert into meetings (title, starts_at, location_text, status) values ('Monthly', now() + interval '5 days', 'Birtamod', 'approved') returning id, status`)
    mId = r[0].id
    expect(r[0].status).toBe('proposed')
    await expect(as(ids.sec, `update meetings set status = 'approved' where id = $1`, [mId])).rejects.toThrow()
    await as(ids.chair, `update meetings set status = 'approved' where id = $1`, [mId])
  })
  it('moving an approved meeting sends it back for approval', async () => {
    const r = await as(ids.sec, `update meetings set location_text = 'Damak' where id = $1 returning status`, [mId])
    expect(r[0].status).toBe('proposed')
  })
  it('minutes need chairman approval and then lock', async () => {
    await as(ids.sec, `update meetings set minutes = 'decided X', minutes_status = 'submitted' where id = $1`, [mId])
    await expect(as(ids.sec, `update meetings set minutes_status = 'approved' where id = $1`, [mId])).rejects.toThrow()
    await as(ids.chair, `update meetings set minutes_status = 'approved' where id = $1`, [mId])
    await expect(as(ids.sec, `update meetings set minutes = 'changed' where id = $1`, [mId])).rejects.toThrow(/cannot be changed/)
  })
  it('absence streaks are visible to officers only', async () => {
    await admin(`update meetings set status = 'held' where id = $1`, [mId])
    await as(ids.sec, `insert into attendance values ($1, $2, 'present')`, [mId, ids.ram])
    const rows = await as(ids.sec, `select * from absence_streaks()`)
    expect(rows.find((r: any) => r.member_id === ids.ram).streak).toBe(0)
    expect(rows.find((r: any) => r.member_id === ids.sita).streak).toBe(1)
    expect(await as(ids.ram, `select * from absence_streaks()`)).toHaveLength(0)
  })
})

describe('due day, receipts, RSVP and meeting fines', () => {
  it('settings now default to the 5th with late fees on', async () => {
    const r = await admin(`select due_day_bs, late_fees_enabled, meeting_absence_fine from settings`)
    expect(r[0]).toMatchObject({ due_day_bs: 5, late_fees_enabled: true })
    expect(Number(r[0].meeting_absence_fine)).toBe(100)
  })
  it('treasurer can set the QR but not other settings', async () => {
    await as(ids.treas, `update settings set payment_qr_path = 'qr/x.png' where id = 1`)
    await expect(as(ids.treas, `update settings set interest_pct_per_month = 1 where id = 1`)).rejects.toThrow(/chairman/)
    await expect(as(ids.ram, `update settings set payment_qr_path = 'y' where id = 1`).then((r) => r)).resolves.toBeDefined()
    expect((await admin(`select payment_qr_path from settings`))[0].payment_qr_path).toBe('qr/x.png')
  })
  it('members upload receipts; only money officers accept them', async () => {
    const r = await as(ids.sita, `insert into payment_proofs (member_id, bs_year, bs_month, amount, path, status) values ($1, 2083, 9, 2000, 'p', 'accepted') returning id, status`, [ids.sita])
    expect(r[0].status).toBe('pending')
    await as(ids.sita, `update payment_proofs set status = 'accepted' where id = $1`, [r[0].id])
    expect((await admin(`select status from payment_proofs where id = $1`, [r[0].id]))[0].status).toBe('pending')
    expect(await as(ids.ram, `select id from payment_proofs`)).toHaveLength(0)
    const u = await as(ids.treas, `update payment_proofs set status = 'accepted' where id = $1 returning reviewed_by`, [r[0].id])
    expect(u[0].reviewed_by).toBe(ids.treas)
  })
  let mId = ''
  it('members say if they will attend, before the meeting only', async () => {
    mId = (await as(ids.chair, `insert into meetings (title, starts_at, location_text) values ('Next', now() + interval '2 days', 'X') returning id`))[0].id
    await as(ids.ram, `insert into meeting_rsvp (meeting_id, member_id, response, reason) values ($1, $2, 'no', 'travelling')`, [mId, ids.ram])
    await as(ids.sita, `insert into meeting_rsvp (meeting_id, member_id, response) values ($1, $2, 'yes')`, [mId, ids.sita])
    await expect(as(ids.ram, `insert into meeting_rsvp (meeting_id, member_id, response) values ($1, $2, 'yes')`, [mId, ids.sita])).rejects.toThrow()
    expect(await as(ids.newbie, `select * from meeting_rsvp where meeting_id = $1`, [mId])).toHaveLength(2)
  })
  it('absent without notice gets the Rs 100 fine; informed absence does not', async () => {
    await admin(`update meetings set starts_at = now() - interval '1 hour', status = 'held' where id = $1`, [mId])
    await expect(as(ids.ram, `update meeting_rsvp set response = 'yes' where meeting_id = $1 and member_id = $2`, [mId, ids.ram])).rejects.toThrow(/before the meeting/)
    await as(ids.sec, `insert into attendance values ($1, $2, 'absent'), ($1, $3, 'absent')`, [mId, ids.ram, ids.sita])
    const att = await admin(`select member_id, status from attendance where meeting_id = $1`, [mId])
    expect(att.find((a: any) => a.member_id === ids.ram).status).toBe('absent_informed')
    const f = await admin(`select member_id, amount from fines where meeting_id = $1`, [mId])
    expect(f).toHaveLength(1)
    expect(f[0].member_id).toBe(ids.sita)
    expect(Number(f[0].amount)).toBe(100)
  })
  it('correcting attendance removes the unpaid fine', async () => {
    await as(ids.sec, `update attendance set status = 'present' where meeting_id = $1 and member_id = $2`, [mId, ids.sita])
    expect(await admin(`select * from fines where meeting_id = $1`, [mId])).toHaveLength(0)
  })
  it('fines are private to the member and officers; counts are visible to all', async () => {
    await as(ids.sec, `update attendance set status = 'absent' where meeting_id = $1 and member_id = $2`, [mId, ids.sita])
    expect(await as(ids.ram, `select * from fines`)).toHaveLength(0)
    expect(await as(ids.sita, `select * from fines`)).toHaveLength(1)
    await as(ids.sec, `update fines set paid_on = current_date`)
    expect((await admin(`select paid_on from fines`))[0].paid_on).toBeNull()
    await as(ids.treas, `update fines set paid_on = current_date`)
    const stats = await as(ids.ram, `select * from attendance_stats()`)
    expect(stats.find((s: any) => s.member_id === ids.sita)).toMatchObject({ missed: 2, held: 2 })
    expect(stats.find((s: any) => s.member_id === ids.ram)).toMatchObject({ attended: 1, informed: 1, held: 2 })
    expect(Number((await as(ids.ram, `select fund_summary() as s`))[0].s.fines)).toBe(100)
  })
})

describe('designated chairman email', () => {
  it('signing up with the chairman email gives the chairman portal; other emails do not', async () => {
    await admin(`update settings set chairman_email = 'Madan@Example.com' where id = 1`)
    await admin(`insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a1', 'x@x.np', '{"full_name":"Madan Fake"}')`)
    await admin(`insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a2', 'madan@example.com')`)
    const rows = await admin(`select id, role, active from profiles where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000a2') order by id`)
    expect(rows[0]).toMatchObject({ role: 'member', active: false })
    expect(rows[1]).toMatchObject({ role: 'chairman', active: true })
  })
  it('setting the email promotes an existing account', async () => {
    await admin(`update settings set chairman_email = 'sita@x.np' where id = 1`)
    expect((await admin(`select role from profiles where id = $1`, [ids.sita]))[0].role).toBe('chairman')
  })
  it('only the chairman can change it', async () => {
    await expect(as(ids.treas, `update settings set chairman_email = 'treas@x.np' where id = 1`)).rejects.toThrow(/chairman/)
  })
})

describe('saved loan agreement and past records', () => {
  it('a filled copy is saved for the approved loan, and only the treasurer can read it', async () => {
    const loan = (await admin(`select id from loans where member_id = $1 and status = 'disbursed'`, [ids.ram]))[0]
    await admin(`update member_private set citizenship_no = '04-01-1234' where member_id = $1`, [ids.ram])
    const doc = await as(ids.treas, `select data from loan_documents where loan_id = $1`, [loan.id])
    expect(doc).toHaveLength(1)
    expect(doc[0].data.loan.cheque_no).toBe('123')
    expect(doc[0].data.witnesses).toHaveLength(2)
    expect(doc[0].data.witnesses[0].signature).toMatch(/^data:image\/png/)
    expect(await as(ids.chair, `select data from loan_documents`)).toHaveLength(0)
    expect(await as(ids.ram, `select data from loan_documents`)).toHaveLength(0)
    await expect(as(ids.treas, `update loan_documents set data = '{}'`)).resolves.toBeDefined()
    expect((await admin(`select data from loan_documents where loan_id = $1`, [loan.id]))[0].data.loan.cheque_no).toBe('123')
    // calling the builder directly gives nothing, even after later migrations re-grant execute
    const direct = await as(ids.ram, `select build_loan_doc($1) as d`, [loan.id]).catch(() => [{ d: null }])
    expect(direct[0].d).toBeNull()
  })
  it('the treasurer can add a repaid past loan with old repayments, which count in the totals', async () => {
    const before = (await as(ids.treas, `select fund_summary() as s`))[0].s
    await expect(as(ids.ram, `insert into loans (member_id, amount, is_historic, status, disbursed_on, closed_on, interest_pct_per_month, penalty_pct_per_month, term_months)
      values ($1, 20000, true, 'repaid', '2025-01-10', '2025-04-10', 9, 3, 3)`, [ids.ram])).rejects.toThrow(/treasurer/)
    const l = await as(ids.treas, `insert into loans (member_id, amount, is_historic, status, disbursed_on, closed_on, interest_pct_per_month, penalty_pct_per_month, term_months)
      values ($1, 20000, true, 'repaid', '2025-01-10', '2025-04-10', 9, 3, 3) returning id, due_on, status`, [ids.sita])
    expect(l[0].status).toBe('repaid')
    expect(new Date(l[0].due_on).toISOString().slice(0, 10)).toBe('2025-04-10')
    await as(ids.treas, `insert into loan_payments (loan_id, paid_on, principal_part, interest_part) values ($1, '2025-04-10', 20000, 5400)`, [l[0].id])
    const after = (await as(ids.treas, `select fund_summary() as s`))[0].s
    expect(Number(after.lent_total) - Number(before.lent_total)).toBe(20000)
    expect(Number(after.interest_earned) - Number(before.interest_earned)).toBe(5400)
    // corrections and deletion of past entries
    await as(ids.treas, `update loans set amount = 25000, interest_pct_per_month = 8 where id = $1`, [l[0].id])
    expect(Number((await admin(`select amount from loans where id = $1`, [l[0].id]))[0].amount)).toBe(25000)
    expect(await as(ids.treas, `select loan_id from loan_documents where loan_id = $1`, [l[0].id])).toHaveLength(1)
    await as(ids.treas, `delete from loans where id = $1`, [l[0].id])
    expect(await admin(`select id from loans where id = $1`, [l[0].id])).toHaveLength(0)
  })
  it('normal loans cannot be deleted, and past loans cannot skip the date', async () => {
    const loan = (await admin(`select id from loans where member_id = $1 and status = 'disbursed'`, [ids.ram]))[0]
    await as(ids.treas, `delete from loans where id = $1`, [loan.id])
    expect(await admin(`select id from loans where id = $1`, [loan.id])).toHaveLength(1)
    await expect(as(ids.treas, `insert into loans (member_id, amount, is_historic, status, interest_pct_per_month, penalty_pct_per_month, term_months) values ($1, 20000, true, 'disbursed', 9, 3, 3)`, [ids.sita])).rejects.toThrow(/date/)
  })
})

describe('saved signature', () => {
  const sig = 'data:image/png;base64,iVBORw0KGgo='
  it('a member saves their own signature; nobody else can change or see it', async () => {
    await as(ids.sita, `update member_private set signature = $2 where member_id = $1`, [ids.sita, sig])
    expect((await admin(`select signature, signature_updated_at from member_private where member_id = $1`, [ids.sita]))[0].signature_updated_at).not.toBeNull()
    await expect(as(ids.chair, `update member_private set signature = null where member_id = $1`, [ids.sita])).rejects.toThrow(/own signature/)
    expect(await as(ids.ram, `select signature from member_private where member_id = $1`, [ids.sita])).toHaveLength(0)
    await expect(as(ids.sita, `update member_private set signature = 'hello' where member_id = $1`, [ids.sita])).rejects.toThrow(/PNG/)
    // the chairman can still edit other private fields without touching it
    await as(ids.chair, `update member_private set citizenship_district = 'Jhapa' where member_id = $1`, [ids.sita])
  })
})
