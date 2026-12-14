import { describe, expect, it } from 'vitest'
import { adToBS, bsToAD, bsMonthDays, formatBS, lateFee, todayNepal, recentBSMonths } from './bs'
import { amountInNepaliWords, rs } from './money'
import { loanState, splitPayment } from './loanCalc'
import { cleanSupabaseUrl } from './supabase'

describe('supabase url', () => {
  it('strips trailing slash and /rest/v1', () => {
    for (const u of ['https://ab.supabase.co', 'https://ab.supabase.co/', 'https://ab.supabase.co/rest/v1/', ' https://ab.supabase.co/rest/v1 '])
      expect(cleanSupabaseUrl(u)).toBe('https://ab.supabase.co')
  })
})

describe('BS calendar', () => {
  it('converts AD <-> BS', () => {
    expect(adToBS('2026-12-14')).toEqual({ y: 2083, m: 8, d: 28 })
    expect(bsToAD({ y: 2083, m: 8, d: 28 })).toBe('2026-12-14')
    expect(adToBS('2026-04-14')).toEqual({ y: 2083, m: 1, d: 1 })
  })
  it('formats in Nepali and English', () => {
    expect(formatBS('2026-12-14', 'np')).toBe('२८ मंसिर २०८३')
    expect(formatBS('2026-12-14', 'en')).toBe('28 Mangsir 2083')
  })
  it('knows month lengths', () => {
    expect(bsMonthDays(2083, 8)).toBeGreaterThanOrEqual(29)
  })
  it('uses Nepal time for "today"', () => {
    expect(todayNepal(new Date('2026-12-13T18:20:00Z'))).toBe('2026-12-14') // 00:05 in Nepal
  })
  it('late fee is Rs 50 per day after the due day', () => {
    const due = bsToAD({ y: 2083, m: 8, d: 15 })
    expect(lateFee(2083, 8, due, 15, 50)).toBe(0)
    expect(lateFee(2083, 8, bsToAD({ y: 2083, m: 8, d: 18 }), 15, 50)).toBe(150)
  })
  it('lists recent months across the year boundary', () => {
    expect(recentBSMonths({ y: 2083, m: 2, d: 1 }, 3)).toEqual([{ y: 2083, m: 2 }, { y: 2083, m: 1 }, { y: 2082, m: 12 }])
  })
})

describe('money', () => {
  it('formats rupees', () => {
    expect(rs(100000, 'en')).toBe('Rs 1,00,000')
    expect(rs(100000, 'np')).toBe('रु. १,००,०००')
  })
  it('writes amounts in Nepali words', () => {
    expect(amountInNepaliWords(100000)).toBe('एक लाख')
    expect(amountInNepaliWords(50000)).toBe('पचास हजार')
    expect(amountInNepaliWords(125500)).toBe('एक लाख पच्चीस हजार पाँच सय')
  })
})

describe('loan interest', () => {
  const loan = { amount: 100000, interest_pct_per_month: 9, penalty_pct_per_month: 3, disbursed_on: '2026-12-01', due_on: '2027-03-01' }
  it('a 1 lakh loan for the full 3 months (90 days) costs Rs 27,000', () => {
    const s = loanState(loan, [], '2027-03-01')
    expect(s.interestDue).toBe(27000)
    expect(s.penaltyDue).toBe(0)
    expect(s.totalDue).toBe(127000)
    expect(s.fullTermInterest).toBe(27000)
  })
  it('adds 3% a month penalty once overdue', () => {
    const s = loanState(loan, [], '2027-03-31') // 30 days late
    expect(s.interestDue).toBe(36000)
    expect(s.penaltyDue).toBe(3000)
    expect(s.daysOverdue).toBe(30)
  })
  it('a part payment of principal lowers later interest', () => {
    const pays = [{ paid_on: '2026-12-31', principal_part: 50000, interest_part: 9000, penalty_part: 0 }]
    const s = loanState(loan, pays, '2027-01-30')
    expect(s.principalOutstanding).toBe(50000)
    expect(s.interestDue).toBe(4500)
  })
  it('splits a payment penalty -> interest -> principal', () => {
    const s = loanState(loan, [], '2027-03-31')
    expect(splitPayment(50000, s)).toEqual({ penalty_part: 3000, interest_part: 36000, principal_part: 11000, extra: 0 })
  })
})
