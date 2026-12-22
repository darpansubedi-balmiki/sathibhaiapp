import type { Loan, LoanWitness } from './types'

/** What a loan request still needs before the treasurer can recommend it. */
export function loanReadiness(
  loan: Pick<Loan, 'borrower_signed_at' | 'cheque_photo_path'> & { borrower_signature?: string | null },
  witnesses: Pick<LoanWitness, 'status'>[],
  minWitnesses: number,
) {
  const signed = witnesses.filter((w) => w.status === 'signed').length
  const signedByBorrower = !!(loan.borrower_signed_at || loan.borrower_signature)
  const cheque = !!loan.cheque_photo_path
  return { signed, signedByBorrower, cheque, witnessesDone: signed >= minWitnesses, ready: signedByBorrower && cheque && signed >= minWitnesses }
}
