-- =====================================================================
-- Sathi Bhai Investment Fund: database schema for Supabase
-- Run this whole file once in Supabase > SQL Editor > New query > Run.
-- It is safe to read top to bottom: tables, then security rules (RLS),
-- then helper functions, then storage buckets.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
do $$ begin
  create type member_role as enum ('member', 'treasurer', 'secretary', 'chairman');
exception when duplicate_object then null; end $$;

do $$ begin
  create type loan_status as enum ('requested', 'treasurer_ok', 'approved', 'disbursed', 'repaid', 'rejected', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type meeting_status as enum ('proposed', 'approved', 'cancelled', 'held');
exception when duplicate_object then null; end $$;

do $$ begin
  create type minutes_status as enum ('none', 'draft', 'submitted', 'approved');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Settings (one row). The chairman can change these in the app.
-- ---------------------------------------------------------------------
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  fund_name text not null default 'साथी भाइ इन्भेष्टमेन्ट',
  share_amount numeric not null default 10000,
  monthly_amount numeric not null default 2000,
  late_fee_per_day numeric not null default 50,
  -- Day of the Nepali (BS) month by which the monthly payment is due.
  -- Not yet decided by the group; 15 is a placeholder the chairman can change.
  due_day_bs int not null default 15 check (due_day_bs between 1 and 32),
  late_fees_enabled boolean not null default false,
  loan_min numeric not null default 10000,
  loan_max numeric not null default 100000,
  interest_pct_per_month numeric not null default 9,
  penalty_pct_per_month numeric not null default 3,
  loan_term_months int not null default 3,
  min_witnesses int not null default 2,
  -- 'undecided' | 'by_contribution' | 'equal'
  profit_split text not null default 'undecided' check (profit_split in ('undecided','by_contribution','equal')),
  updated_at timestamptz not null default now()
);
insert into settings (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------------------
-- Members. Public profile: every active member can read it.
-- ---------------------------------------------------------------------
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  full_name_np text,
  phone text,
  photo_path text,
  role member_role not null default 'member',
  active boolean not null default false,     -- chairman activates new sign-ups
  joined_on date,                            -- stored in AD, shown in BS
  father_or_spouse_name text,
  permanent_address text,
  current_address text,
  home_lat double precision,
  home_lng double precision,
  home_saved_at timestamptz,
  emergency_contact_name text,
  emergency_contact_phone text,
  occupation text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Sensitive details: only the member themselves and the chairman.
create table if not exists member_private (
  member_id uuid primary key references profiles(id) on delete cascade,
  date_of_birth date,
  citizenship_no text,
  citizenship_district text,
  citizenship_issued_on date,
  citizenship_front_path text,
  citizenship_back_path text,
  nid_no text,
  nid_path text,
  nominee_name text,
  nominee_relation text,
  nominee_phone text,
  nominee_citizenship_no text,
  bank_name text,
  bank_branch text,
  bank_account_name text,
  bank_account_no text,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Money in: share (once) and monthly contributions.
-- ---------------------------------------------------------------------
create table if not exists contributions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('share', 'monthly')),
  bs_year int,              -- for monthly: which BS month this pays for
  bs_month int check (bs_month between 1 and 12),
  amount numeric not null check (amount >= 0),
  late_fee numeric not null default 0 check (late_fee >= 0),
  paid_on date not null default current_date,
  note text,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  constraint monthly_needs_period check (kind = 'share' or (bs_year is not null and bs_month is not null))
);
create unique index if not exists contributions_one_share on contributions(member_id) where kind = 'share';
create unique index if not exists contributions_one_month on contributions(member_id, bs_year, bs_month) where kind = 'monthly';

-- Other income / expenses of the fund (bank charges, stationery, etc.)
create table if not exists ledger_entries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('income', 'expense')),
  amount numeric not null check (amount > 0),
  description text not null,
  entry_on date not null default current_date,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Loans
-- ---------------------------------------------------------------------
create table if not exists loans (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references profiles(id) on delete restrict,
  amount numeric not null check (amount > 0),
  purpose text,
  status loan_status not null default 'requested',
  guarantor_id uuid references profiles(id),
  -- Witnesses on the agreement: [{name, address, citizenship_no}]
  witnesses jsonb not null default '[]'::jsonb,
  -- Security cheque (amount filled in, per group decision)
  cheque_bank text,
  cheque_branch text,
  cheque_account_name text,
  cheque_account_no text,
  cheque_no text,
  cheque_amount numeric,
  citizenship_copy_received boolean not null default false,
  -- Rates are copied from settings when the loan is requested,
  -- so later setting changes don't alter an existing loan.
  interest_pct_per_month numeric not null,
  penalty_pct_per_month numeric not null,
  term_months int not null,
  requested_at timestamptz not null default now(),
  treasurer_id uuid references profiles(id),
  treasurer_at timestamptz,
  chairman_id uuid references profiles(id),
  chairman_at timestamptz,
  disbursed_on date,
  due_on date,
  closed_on date,
  rejection_reason text,
  note text,
  updated_at timestamptz not null default now()
);
create index if not exists loans_member on loans(member_id);

create table if not exists loan_payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references loans(id) on delete cascade,
  paid_on date not null default current_date,
  principal_part numeric not null default 0 check (principal_part >= 0),
  interest_part numeric not null default 0 check (interest_part >= 0),
  penalty_part numeric not null default 0 check (penalty_part >= 0),
  note text,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists loan_payments_loan on loan_payments(loan_id);

-- ---------------------------------------------------------------------
-- Meetings, minutes, attendance, notices
-- ---------------------------------------------------------------------
create table if not exists meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  starts_at timestamptz not null,
  location_text text not null,
  location_lat double precision,
  location_lng double precision,
  agenda text,
  status meeting_status not null default 'proposed',
  created_by uuid references profiles(id),
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  minutes text,
  minutes_status minutes_status not null default 'none',
  minutes_approved_by uuid references profiles(id),
  minutes_approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists attendance (
  meeting_id uuid not null references meetings(id) on delete cascade,
  member_id uuid not null references profiles(id) on delete cascade,
  status text not null check (status in ('present', 'absent', 'absent_informed')),
  primary key (meeting_id, member_id)
);

create table if not exists notices (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Push notifications
-- ---------------------------------------------------------------------
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Used by the server so the same reminder is never sent twice.
create table if not exists notification_log (
  key text primary key,
  sent_at timestamptz not null default now()
);

-- In-app inbox, so notifications can be read later even without push.
create table if not exists inbox (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  body text not null,
  url text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists inbox_member on inbox(member_id, created_at desc);

-- =====================================================================
-- Helper functions (security definer so they can read roles safely)
-- =====================================================================
create or replace function my_role() returns member_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active
$$;

create or replace function is_active_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active)
$$;

create or replace function is_chairman() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() = 'chairman', false)
$$;

create or replace function is_officer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('treasurer', 'secretary', 'chairman'), false)
$$;

create or replace function is_money_officer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('treasurer', 'chairman'), false)
$$;

create or replace function is_meeting_officer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('secretary', 'chairman'), false)
$$;

-- New sign-up -> profile row (inactive until the chairman activates it).
-- If the fund has no active chairman yet (a fresh install), the person who
-- signs up becomes chairman automatically. Everyone after that waits for approval.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists (select 1 from profiles where role = 'chairman' and active) into first_user;
  insert into profiles (id, email, full_name, role, active, joined_on)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    case when first_user then 'chairman'::member_role else 'member'::member_role end,
    first_user,
    current_date
  );
  insert into member_private (member_id) values (new.id);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Members may edit their own profile but not their role, active flag or join date.
create or replace function guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null then return new; end if;  -- server / SQL editor
  if not is_chairman() then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.joined_on is distinct from old.joined_on
       or new.email is distinct from old.email then
      raise exception 'Only the chairman can change role, status, email or join date';
    end if;
  end if;
  -- Never leave the fund without a chairman.
  if old.role = 'chairman' and (new.role <> 'chairman' or not new.active) then
    if not exists (select 1 from profiles where role = 'chairman' and active and id <> old.id) then
      raise exception 'Make someone else chairman first';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists profiles_guard on profiles;
create trigger profiles_guard before update on profiles
  for each row execute function guard_profile_update();

-- Loan request rules: amount range, guarantor, one loan at a time.
create or replace function guard_loan_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare s settings;
begin
  select * into s from settings where id = 1;
  if new.member_id <> auth.uid() and not is_money_officer() then
    raise exception 'You can only request a loan for yourself';
  end if;
  if new.amount < s.loan_min or new.amount > s.loan_max then
    raise exception 'Loan must be between % and %', s.loan_min, s.loan_max;
  end if;
  if new.guarantor_id is null or new.guarantor_id = new.member_id then
    raise exception 'Choose another member as guarantor';
  end if;
  if not exists (select 1 from profiles where id = new.guarantor_id and active) then
    raise exception 'Guarantor must be an active member';
  end if;
  if exists (select 1 from loans where member_id = new.member_id
             and status in ('requested', 'treasurer_ok', 'approved', 'disbursed')) then
    raise exception 'Repay or close your current loan before asking for a new one';
  end if;
  new.status := 'requested';
  new.interest_pct_per_month := s.interest_pct_per_month;
  new.penalty_pct_per_month := s.penalty_pct_per_month;
  new.term_months := s.loan_term_months;
  new.requested_at := now();
  return new;
end $$;
drop trigger if exists loans_guard_insert on loans;
create trigger loans_guard_insert before insert on loans
  for each row execute function guard_loan_insert();

-- Loan workflow: request -> treasurer OK -> chairman approves -> treasurer disburses -> repaid.
create or replace function guard_loan_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare r member_role := my_role(); s settings; n_witness int;
begin
  select * into s from settings where id = 1;
  new.updated_at := now();
  -- Rates and borrower are fixed once requested.
  if new.member_id <> old.member_id
     or new.interest_pct_per_month <> old.interest_pct_per_month
     or new.penalty_pct_per_month <> old.penalty_pct_per_month
     or new.term_months <> old.term_months then
    raise exception 'Borrower and rates cannot change after the request';
  end if;

  if new.status = old.status then
    -- Details (cheque, witnesses, notes) can be edited by money officers,
    -- or by the borrower while still only requested.
    if not (r in ('treasurer', 'chairman') or (old.member_id = auth.uid() and old.status = 'requested')) then
      raise exception 'Not allowed';
    end if;
    if old.member_id = auth.uid() and r not in ('treasurer', 'chairman')
       and new.amount <> old.amount and (new.amount < s.loan_min or new.amount > s.loan_max) then
      raise exception 'Loan must be between % and %', s.loan_min, s.loan_max;
    end if;
    return new;
  end if;

  if old.status = 'requested' and new.status = 'cancelled' and old.member_id = auth.uid() then
    return new;
  elsif old.status = 'requested' and new.status in ('treasurer_ok', 'rejected') and r in ('treasurer', 'chairman') then
    new.treasurer_id := auth.uid(); new.treasurer_at := now();
  elsif old.status = 'treasurer_ok' and new.status in ('approved', 'rejected') and r = 'chairman' then
    new.chairman_id := auth.uid(); new.chairman_at := now();
  elsif old.status = 'approved' and new.status = 'disbursed' and r in ('treasurer', 'chairman') then
    n_witness := jsonb_array_length(coalesce(new.witnesses, '[]'::jsonb));
    if coalesce(new.cheque_no, '') = '' or coalesce(new.cheque_bank, '') = '' then
      raise exception 'Record the security cheque (bank and cheque number) before handing over the money';
    end if;
    if n_witness < s.min_witnesses then
      raise exception 'At least % witnesses are needed on the agreement', s.min_witnesses;
    end if;
    new.disbursed_on := coalesce(new.disbursed_on, current_date);
    new.due_on := (new.disbursed_on + make_interval(months => new.term_months))::date;
  elsif old.status = 'disbursed' and new.status = 'repaid' and r in ('treasurer', 'chairman') then
    new.closed_on := coalesce(new.closed_on, current_date);
  elsif new.status = 'rejected' and r = 'chairman' and old.status in ('requested', 'treasurer_ok', 'approved') then
    new.chairman_id := auth.uid(); new.chairman_at := now();
  else
    raise exception 'This step is not allowed for your role (% -> %)', old.status, new.status;
  end if;
  return new;
end $$;
drop trigger if exists loans_guard_update on loans;
create trigger loans_guard_update before update on loans
  for each row execute function guard_loan_update();

-- Meetings: secretary proposes, chairman approves; minutes the same way.
create or replace function guard_meeting_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null then return new; end if;  -- server / SQL editor
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    if is_chairman() then
      -- Chairman's own meetings count as approved.
      new.status := coalesce(nullif(new.status, 'proposed'), 'approved');
      if new.status = 'approved' then new.approved_by := auth.uid(); new.approved_at := now(); end if;
    else
      new.status := 'proposed'; new.approved_by := null; new.approved_at := null;
    end if;
    if new.minutes_status = 'approved' and not is_chairman() then new.minutes_status := 'draft'; end if;
    return new;
  end if;

  if not is_chairman() then
    -- Secretary edits put the meeting back for approval if date/place changed.
    if new.status in ('approved', 'cancelled') and old.status is distinct from new.status then
      raise exception 'Only the chairman can approve or cancel a meeting';
    end if;
    if old.status = 'approved' and (new.starts_at <> old.starts_at or new.location_text <> old.location_text) then
      new.status := 'proposed'; new.approved_by := null; new.approved_at := null;
    end if;
    if new.minutes_status = 'approved' and old.minutes_status <> 'approved' then
      raise exception 'Only the chairman can approve minutes';
    end if;
    if old.minutes_status = 'approved' and new.minutes is distinct from old.minutes then
      raise exception 'Approved minutes cannot be changed';
    end if;
  else
    if new.status = 'approved' and old.status <> 'approved' then
      new.approved_by := auth.uid(); new.approved_at := now();
    end if;
    if new.minutes_status = 'approved' and old.minutes_status <> 'approved' then
      new.minutes_approved_by := auth.uid(); new.minutes_approved_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists meetings_guard on meetings;
create trigger meetings_guard before insert or update on meetings
  for each row execute function guard_meeting_write();

-- Totals every member may see (without exposing other people's records).
create or replace function fund_summary() returns json
language sql stable security definer set search_path = public as $$
  select case when not is_active_member() then null else json_build_object(
    'members', (select count(*) from profiles where active),
    'shares', (select coalesce(sum(amount), 0) from contributions where kind = 'share'),
    'monthly', (select coalesce(sum(amount), 0) from contributions where kind = 'monthly'),
    'late_fees', (select coalesce(sum(late_fee), 0) from contributions),
    'other_income', (select coalesce(sum(amount), 0) from ledger_entries where kind = 'income'),
    'expenses', (select coalesce(sum(amount), 0) from ledger_entries where kind = 'expense'),
    'lent_total', (select coalesce(sum(amount), 0) from loans where status in ('disbursed', 'repaid')),
    'principal_repaid', (select coalesce(sum(principal_part), 0) from loan_payments),
    'interest_earned', (select coalesce(sum(interest_part), 0) from loan_payments),
    'penalty_earned', (select coalesce(sum(penalty_part), 0) from loan_payments),
    'active_loans', (select count(*) from loans where status = 'disbursed'),
    'pending_requests', (select count(*) from loans where status in ('requested', 'treasurer_ok', 'approved'))
  ) end
$$;

-- Per-member contribution totals, for the profit split estimate.
-- Members see only their own number plus the fund-wide total.
create or replace function my_contribution_share() returns json
language sql stable security definer set search_path = public as $$
  select case when not is_active_member() then null else json_build_object(
    'mine', (select coalesce(sum(amount), 0) from contributions where member_id = auth.uid()),
    'all', (select coalesce(sum(amount), 0) from contributions),
    'members', (select count(*) from profiles where active)
  ) end
$$;

-- Consecutive unexplained absences for each member (officers only).
create or replace function absence_streaks() returns table(member_id uuid, streak int)
language sql stable security definer set search_path = public as $$
  with held as (
    select id, starts_at, row_number() over (order by starts_at desc) as rn
    from meetings where status = 'held'
  ), marks as (
    select p.id as member_id, h.rn,
           coalesce(a.status, 'absent') as st
    from profiles p cross join held h
    left join attendance a on a.meeting_id = h.id and a.member_id = p.id
    where p.active and is_officer()
      and (p.joined_on is null or h.starts_at::date >= p.joined_on)
  )
  select member_id,
         coalesce(min(rn) filter (where st <> 'absent') - 1, max(rn))::int as streak
  from marks group by member_id
$$;

-- =====================================================================
-- Row level security
-- =====================================================================
alter table settings enable row level security;
alter table profiles enable row level security;
alter table member_private enable row level security;
alter table contributions enable row level security;
alter table ledger_entries enable row level security;
alter table loans enable row level security;
alter table loan_payments enable row level security;
alter table meetings enable row level security;
alter table attendance enable row level security;
alter table notices enable row level security;
alter table push_subscriptions enable row level security;
alter table notification_log enable row level security;  -- server only (no policies)
alter table inbox enable row level security;

-- settings
drop policy if exists settings_read on settings;
create policy settings_read on settings for select using (is_active_member());
drop policy if exists settings_write on settings;
create policy settings_write on settings for update using (is_chairman()) with check (is_chairman());

-- profiles: everyone active sees the member list; you can always see yourself.
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select
  using (id = auth.uid() or is_active_member());
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update
  using (id = auth.uid() or is_chairman()) with check (id = auth.uid() or is_chairman());
drop policy if exists profiles_delete on profiles;
create policy profiles_delete on profiles for delete using (is_chairman() and id <> auth.uid());

-- member_private: ONLY the member and the chairman.
drop policy if exists private_read on member_private;
create policy private_read on member_private for select
  using (member_id = auth.uid() or is_chairman());
drop policy if exists private_insert on member_private;
create policy private_insert on member_private for insert
  with check (member_id = auth.uid() or is_chairman());
drop policy if exists private_update on member_private;
create policy private_update on member_private for update
  using (member_id = auth.uid() or is_chairman()) with check (member_id = auth.uid() or is_chairman());

-- contributions: your own, or all if you are an officer. Treasurer/chairman write.
drop policy if exists contrib_read on contributions;
create policy contrib_read on contributions for select
  using (member_id = auth.uid() or is_officer());
drop policy if exists contrib_write on contributions;
create policy contrib_write on contributions for all
  using (is_money_officer()) with check (is_money_officer());

drop policy if exists ledger_read on ledger_entries;
create policy ledger_read on ledger_entries for select using (is_officer());
drop policy if exists ledger_write on ledger_entries;
create policy ledger_write on ledger_entries for all
  using (is_money_officer()) with check (is_money_officer());

-- loans: borrower, guarantor, officers.
drop policy if exists loans_read on loans;
create policy loans_read on loans for select
  using (member_id = auth.uid() or guarantor_id = auth.uid() or is_officer());
drop policy if exists loans_insert on loans;
create policy loans_insert on loans for insert
  with check (is_active_member() and (member_id = auth.uid() or is_money_officer()));
drop policy if exists loans_update on loans;
create policy loans_update on loans for update
  using (member_id = auth.uid() or is_money_officer());

drop policy if exists loanpay_read on loan_payments;
create policy loanpay_read on loan_payments for select
  using (is_officer() or exists (select 1 from loans l where l.id = loan_id and l.member_id = auth.uid()));
drop policy if exists loanpay_write on loan_payments;
create policy loanpay_write on loan_payments for all
  using (is_money_officer()) with check (is_money_officer());

-- meetings: everyone reads; secretary/chairman write.
drop policy if exists meetings_read on meetings;
create policy meetings_read on meetings for select using (is_active_member());
drop policy if exists meetings_insert on meetings;
create policy meetings_insert on meetings for insert with check (is_meeting_officer());
drop policy if exists meetings_update on meetings;
create policy meetings_update on meetings for update using (is_meeting_officer());
drop policy if exists meetings_delete on meetings;
create policy meetings_delete on meetings for delete using (is_chairman());

drop policy if exists attendance_read on attendance;
create policy attendance_read on attendance for select
  using (member_id = auth.uid() or is_officer());
drop policy if exists attendance_write on attendance;
create policy attendance_write on attendance for all
  using (is_meeting_officer()) with check (is_meeting_officer());

drop policy if exists notices_read on notices;
create policy notices_read on notices for select using (is_active_member());
drop policy if exists notices_write on notices;
create policy notices_write on notices for all
  using (is_meeting_officer()) with check (is_meeting_officer());

drop policy if exists push_own on push_subscriptions;
create policy push_own on push_subscriptions for all
  using (member_id = auth.uid()) with check (member_id = auth.uid());

drop policy if exists inbox_own_read on inbox;
create policy inbox_own_read on inbox for select using (member_id = auth.uid());
drop policy if exists inbox_own_update on inbox;
create policy inbox_own_update on inbox for update using (member_id = auth.uid());

-- =====================================================================
-- Storage: profile photos (members can see) and private documents
-- (citizenship/NID scans: only the owner and the chairman).
-- Files are stored under a folder named after the member's id.
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false), ('private-docs', 'private-docs', false)
on conflict (id) do nothing;

drop policy if exists photos_read on storage.objects;
create policy photos_read on storage.objects for select
  using (bucket_id = 'photos' and is_active_member());
drop policy if exists photos_write on storage.objects;
create policy photos_write on storage.objects for insert
  with check (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or is_chairman()));
drop policy if exists photos_update on storage.objects;
create policy photos_update on storage.objects for update
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or is_chairman()));

drop policy if exists docs_read on storage.objects;
create policy docs_read on storage.objects for select
  using (bucket_id = 'private-docs' and ((storage.foldername(name))[1] = auth.uid()::text or is_chairman()));
drop policy if exists docs_write on storage.objects;
create policy docs_write on storage.objects for insert
  with check (bucket_id = 'private-docs' and ((storage.foldername(name))[1] = auth.uid()::text or is_chairman()));
drop policy if exists docs_update on storage.objects;
create policy docs_update on storage.objects for update
  using (bucket_id = 'private-docs' and ((storage.foldername(name))[1] = auth.uid()::text or is_chairman()));
drop policy if exists docs_delete on storage.objects;
create policy docs_delete on storage.objects for delete
  using (bucket_id in ('private-docs', 'photos') and ((storage.foldername(name))[1] = auth.uid()::text or is_chairman()));

-- =====================================================================
-- Table privileges. Newer Supabase projects no longer grant these
-- automatically. Every table above has row level security turned on, so
-- these grants only let the policies decide; they do not open any data.
-- The anon (signed-out) role gets nothing.
-- =====================================================================
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;
