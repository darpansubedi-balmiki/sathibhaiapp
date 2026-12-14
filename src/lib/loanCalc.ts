// Loan maths. Simple interest, counted per day at (monthly rate / 30).
// After the due date an extra penalty rate is added on the unpaid principal.
// Payments are recorded already split into principal / interest / penalty.
import { daysBetween } from './bs'

export type LoanLike = {
  amount: number
  interest_pct_per_month: number
  penalty_pct_per_month: number
  disbursed_on: string | null
  due_on: string | null
}
export type PaymentLike = { paid_on: string; principal_part: number; interest_part: number; penalty_part: number }

export type LoanState = {
  principalOutstanding: number
  interestAccrued: number
  interestPaid: number
  interestDue: number
  penaltyAccrued: number
  penaltyPaid: number
  penaltyDue: number
  totalDue: number
  daysToDue: number | null // negative when overdue
  daysOverdue: number
  /** Interest for the full term if repaid on the due date (for the agreement form). */
  fullTermInterest: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function loanState(loan: LoanLike, payments: PaymentLike[], asOf: string): LoanState {
  const P = Number(loan.amount)
  const rate = Number(loan.interest_pct_per_month) / 100 / 30
  const pen = Number(loan.penalty_pct_per_month) / 100 / 30
  let principal = P, interest = 0, penalty = 0, iPaid = 0, pPaid = 0
  const start = loan.disbursed_on
  const due = loan.due_on
  const fullTermInterest = start && due ? r2(P * rate * daysBetween(start, due)) : 0

  if (!start) {
    return { principalOutstanding: P, interestAccrued: 0, interestPaid: 0, interestDue: 0, penaltyAccrued: 0, penaltyPaid: 0,
      penaltyDue: 0, totalDue: P, daysToDue: null, daysOverdue: 0, fullTermInterest }
  }

  const accrue = (from: string, to: string) => {
    const days = daysBetween(from, to)
    if (days <= 0 || principal <= 0) return
    interest += principal * rate * days
    if (due) {
      const lateFrom = from > due ? from : due
      const lateDays = daysBetween(lateFrom, to)
      if (lateDays > 0) penalty += principal * pen * lateDays
    }
  }

  let cursor = start
  const sorted = [...payments].sort((a, b) => a.paid_on.localeCompare(b.paid_on))
  for (const p of sorted) {
    const when = p.paid_on < cursor ? cursor : p.paid_on
    accrue(cursor, when)
    cursor = when
    principal -= Number(p.principal_part)
    iPaid += Number(p.interest_part)
    pPaid += Number(p.penalty_part)
  }
  if (asOf > cursor) accrue(cursor, asOf)

  principal = Math.max(0, r2(principal))
  const interestDue = Math.max(0, r2(interest - iPaid))
  const penaltyDue = Math.max(0, r2(penalty - pPaid))
  const daysToDue = due ? daysBetween(asOf, due) : null
  return {
    principalOutstanding: principal,
    interestAccrued: r2(interest), interestPaid: r2(iPaid), interestDue,
    penaltyAccrued: r2(penalty), penaltyPaid: r2(pPaid), penaltyDue,
    totalDue: r2(principal + interestDue + penaltyDue),
    daysToDue,
    daysOverdue: daysToDue !== null && daysToDue < 0 && principal > 0 ? -daysToDue : 0,
    fullTermInterest,
  }
}

/** Split a payment: penalty first, then interest, then principal. */
export function splitPayment(amount: number, s: LoanState) {
  let left = amount
  const penalty_part = Math.min(left, s.penaltyDue); left -= penalty_part
  const interest_part = Math.min(left, s.interestDue); left -= interest_part
  const principal_part = Math.min(left, s.principalOutstanding); left -= principal_part
  return { penalty_part: r2(penalty_part), interest_part: r2(interest_part), principal_part: r2(principal_part), extra: r2(left) }
}
