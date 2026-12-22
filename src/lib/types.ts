export type Role = 'member' | 'treasurer' | 'secretary' | 'chairman'
export type LoanStatus = 'requested' | 'treasurer_ok' | 'approved' | 'disbursed' | 'repaid' | 'rejected' | 'cancelled'

export type Profile = {
  id: string
  email: string | null
  full_name: string
  full_name_np: string | null
  phone: string | null
  photo_path: string | null
  role: Role
  active: boolean
  joined_on: string | null
  father_or_spouse_name: string | null
  permanent_address: string | null
  current_address: string | null
  home_lat: number | null
  home_lng: number | null
  home_saved_at: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  occupation: string | null
}

export type MemberPrivate = {
  member_id: string
  signature?: string | null
  signature_updated_at?: string | null
  date_of_birth: string | null
  citizenship_no: string | null
  citizenship_district: string | null
  citizenship_issued_on: string | null
  citizenship_front_path: string | null
  citizenship_back_path: string | null
  nid_no: string | null
  nid_path: string | null
  nominee_name: string | null
  nominee_relation: string | null
  nominee_phone: string | null
  nominee_citizenship_no: string | null
  bank_name: string | null
  bank_branch: string | null
  bank_account_name: string | null
  bank_account_no: string | null
}

export type Settings = {
  fund_name: string
  share_amount: number
  monthly_amount: number
  late_fee_per_day: number
  due_day_bs: number
  late_fees_enabled: boolean
  loan_min: number
  loan_max: number
  interest_pct_per_month: number
  penalty_pct_per_month: number
  loan_term_months: number
  min_witnesses: number
  profit_split: 'undecided' | 'by_contribution' | 'equal'
  meeting_absence_fine: number
  payment_qr_path: string | null
  payment_instructions: string | null
  chairman_email: string | null
}

export type PaymentProof = {
  id: string
  member_id: string
  bs_year: number
  bs_month: number
  amount: number
  path: string
  note: string | null
  status: 'pending' | 'accepted' | 'rejected'
  submitted_at: string
  reject_reason: string | null
}

export type Fine = {
  id: string
  member_id: string
  kind: string
  meeting_id: string | null
  amount: number
  paid_on: string | null
  note: string | null
  created_at: string
}

export type Rsvp = { meeting_id: string; member_id: string; response: 'yes' | 'no'; reason: string | null; responded_at: string }
export type AttendanceStat = { member_id: string; attended: number; informed: number; missed: number; held: number }

export type Contribution = {
  id: string
  member_id: string
  kind: 'share' | 'monthly'
  bs_year: number | null
  bs_month: number | null
  amount: number
  late_fee: number
  paid_on: string
  note: string | null
}

export type Witness = { name: string; address: string; citizenship_no: string }

export type Loan = {
  id: string
  member_id: string
  amount: number
  purpose: string | null
  status: LoanStatus
  guarantor_id: string | null
  witnesses: Witness[]
  cheque_bank: string | null
  cheque_branch: string | null
  cheque_account_name: string | null
  cheque_account_no: string | null
  cheque_no: string | null
  cheque_amount: number | null
  citizenship_copy_received: boolean
  interest_pct_per_month: number
  penalty_pct_per_month: number
  term_months: number
  requested_at: string
  treasurer_id: string | null
  treasurer_at: string | null
  chairman_id: string | null
  chairman_at: string | null
  disbursed_on: string | null
  due_on: string | null
  closed_on: string | null
  rejection_reason: string | null
  note: string | null
  borrower_signature: string | null
  borrower_signed_at: string | null
  cheque_photo_path: string | null
  is_historic: boolean
}

export type LoanWitness = {
  loan_id: string
  member_id: string
  status: 'pending' | 'signed' | 'declined'
  signature: string | null
  signed_at: string | null
  decline_reason: string | null
  created_at: string
}

export type LoanPayment = {
  id: string
  loan_id: string
  paid_on: string
  principal_part: number
  interest_part: number
  penalty_part: number
  note: string | null
}

export type Meeting = {
  id: string
  title: string
  starts_at: string
  location_text: string
  location_lat: number | null
  location_lng: number | null
  agenda: string | null
  status: 'proposed' | 'approved' | 'cancelled' | 'held'
  created_by: string | null
  approved_by: string | null
  minutes: string | null
  minutes_status: 'none' | 'draft' | 'submitted' | 'approved'
}

export type Notice = { id: string; title: string; body: string; created_by: string | null; created_at: string }
export type InboxItem = { id: string; title: string; body: string; url: string | null; read: boolean; created_at: string }

export type Summary = {
  members: number
  shares: number
  monthly: number
  late_fees: number
  fines: number
  other_income: number
  expenses: number
  lent_total: number
  principal_repaid: number
  interest_earned: number
  penalty_earned: number
  active_loans: number
  pending_requests: number
}
