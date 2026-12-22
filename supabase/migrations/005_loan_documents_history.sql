-- =====================================================================
-- 005: Saved loan agreement (treasurer only) and past records.
--  * When a loan is approved, a filled copy of the ऋण सम्झौता तथा कबुलियतनामा
--    is saved from the loan, borrower, guarantor, witness and signature data.
--    It is refreshed until the money is handed over, then kept as it is.
--    Only the treasurer can open it.
--  * The treasurer (or chairman) can add loans from before the app existed,
--    already given or already repaid, and correct them.
-- Safe to run more than once.
-- =====================================================================

alter table loans add column if not exists is_historic boolean not null default false;

create table if not exists loan_documents (
  loan_id uuid primary key references loans(id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table loan_documents enable row level security;
drop policy if exists loandoc_read on loan_documents;
create policy loandoc_read on loan_documents for select using (my_role() = 'treasurer');
-- No insert/update/delete policies: only the trigger below writes here.

create or replace function build_loan_doc(lid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'loan', to_jsonb(l) - 'note',
    'borrower', jsonb_build_object(
      'full_name', b.full_name, 'full_name_np', b.full_name_np, 'phone', b.phone,
      'permanent_address', b.permanent_address, 'current_address', b.current_address,
      'citizenship_no', mp.citizenship_no, 'citizenship_district', mp.citizenship_district),
    'guarantor', (select coalesce(nullif(full_name_np, ''), full_name) from profiles where id = l.guarantor_id),
    'chairman', (select jsonb_build_object('name', coalesce(nullif(full_name_np, ''), full_name), 'role', role) from profiles where id = l.chairman_id),
    'witnesses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', coalesce(nullif(p.full_name_np, ''), p.full_name),
        'address', coalesce(nullif(p.permanent_address, ''), p.current_address),
        'citizenship_no', wp.citizenship_no, 'signature', w.signature, 'signed_at', w.signed_at) order by w.created_at)
      from loan_witnesses w join profiles p on p.id = w.member_id
      left join member_private wp on wp.member_id = w.member_id
      where w.loan_id = l.id and w.status = 'signed'), '[]'::jsonb),
    'generated_at', now())
  from loans l join profiles b on b.id = l.member_id
  left join member_private mp on mp.member_id = l.member_id
  where l.id = lid
    -- Only usable from save_loan_doc (and the backfill below), never called directly by a member.
    and current_setting('sathi.building_doc', true) = 'on'
$$;
revoke execute on function build_loan_doc(uuid) from public, authenticated;

create or replace function save_loan_doc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved'
     or (new.status = 'disbursed' and (tg_op = 'INSERT' or old.status is distinct from 'disbursed'))
     or (tg_op = 'INSERT' and new.is_historic)
     or (tg_op = 'UPDATE' and new.is_historic and not exists (select 1 from loan_documents where loan_id = new.id)) then
    perform set_config('sathi.building_doc', 'on', true);
    insert into loan_documents (loan_id, data) values (new.id, build_loan_doc(new.id))
    on conflict (loan_id) do update set data = excluded.data, updated_at = now();
    perform set_config('sathi.building_doc', 'off', true);
  end if;
  return new;
end $$;
drop trigger if exists loans_save_doc on loans;
create trigger loans_save_doc after insert or update on loans
  for each row execute function save_loan_doc();

-- Past loans: the money officers may insert them already given or repaid.
create or replace function guard_loan_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare s settings;
begin
  select * into s from settings where id = 1;
  if new.is_historic then
    if not is_money_officer() and auth.uid() is not null then
      raise exception 'Only the treasurer or chairman can add past loans';
    end if;
    if new.status not in ('disbursed', 'repaid') then raise exception 'A past loan must be running or repaid'; end if;
    if new.disbursed_on is null then raise exception 'Enter the date the loan was given'; end if;
    if new.guarantor_id = new.member_id then raise exception 'Choose another member as guarantor'; end if;
    new.interest_pct_per_month := coalesce(new.interest_pct_per_month, s.interest_pct_per_month);
    new.penalty_pct_per_month := coalesce(new.penalty_pct_per_month, s.penalty_pct_per_month);
    new.term_months := coalesce(new.term_months, s.loan_term_months);
    new.due_on := coalesce(new.due_on, (new.disbursed_on + make_interval(months => new.term_months))::date);
    if new.status = 'repaid' and new.closed_on is null then raise exception 'Enter the date it was fully repaid'; end if;
    if new.status = 'disbursed' and exists (select 1 from loans where member_id = new.member_id and status = 'disbursed') then
      raise exception 'This member already has a running loan';
    end if;
    new.requested_at := new.disbursed_on::timestamptz;
    new.treasurer_id := auth.uid();
    return new;
  end if;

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

-- Loan workflow (as in 004), plus corrections to past loans by the money officers.
create or replace function guard_loan_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare r member_role := my_role(); s settings; n_witness int;
begin
  select * into s from settings where id = 1;
  new.updated_at := now();
  if new.is_historic is distinct from old.is_historic and auth.uid() is not null then
    raise exception 'Not allowed';
  end if;
  if old.is_historic and r in ('treasurer', 'chairman') then
    -- Corrections to a past loan: anything except the borrower.
    if new.member_id <> old.member_id then raise exception 'Delete the entry and add it again to change the borrower'; end if;
    if new.status not in ('disbursed', 'repaid') then raise exception 'A past loan must be running or repaid'; end if;
    if new.status = 'repaid' then new.closed_on := coalesce(new.closed_on, current_date); else new.closed_on := null; end if;
    if new.disbursed_on is distinct from old.disbursed_on or new.term_months <> old.term_months then
      new.due_on := (new.disbursed_on + make_interval(months => new.term_months))::date;
    end if;
    return new;
  end if;
  if new.member_id <> old.member_id
     or new.interest_pct_per_month <> old.interest_pct_per_month
     or new.penalty_pct_per_month <> old.penalty_pct_per_month
     or new.term_months <> old.term_months then
    raise exception 'Borrower and rates cannot change after the request';
  end if;
  if new.borrower_signature is distinct from old.borrower_signature then
    if old.member_id <> auth.uid() and auth.uid() is not null then
      raise exception 'Only the borrower can sign';
    end if;
    new.borrower_signed_at := case when new.borrower_signature is null then null else now() end;
  end if;

  if new.status = old.status then
    if auth.uid() is null then return new; end if;
    if not (r in ('treasurer', 'chairman') or (old.member_id = auth.uid() and old.status = 'requested')) then
      raise exception 'Not allowed';
    end if;
    if new.amount <> old.amount and signed_witnesses(old.id) > 0 then
      raise exception 'The amount cannot change after a witness has signed';
    end if;
    if old.member_id = auth.uid() and r not in ('treasurer', 'chairman')
       and new.amount <> old.amount and (new.amount < s.loan_min or new.amount > s.loan_max) then
      raise exception 'Loan must be between % and %', s.loan_min, s.loan_max;
    end if;
    return new;
  end if;

  if old.status = 'requested' and new.status = 'cancelled' and old.member_id = auth.uid() then
    return new;
  elsif old.status = 'requested' and new.status = 'treasurer_ok' and r in ('treasurer', 'chairman') then
    if coalesce(new.borrower_signature, '') = '' then raise exception 'The borrower has not signed the request yet'; end if;
    if coalesce(new.cheque_photo_path, '') = '' then raise exception 'The cheque photo is missing'; end if;
    if signed_witnesses(old.id) < s.min_witnesses then
      raise exception 'Waiting for % witnesses to sign', s.min_witnesses;
    end if;
    new.treasurer_id := auth.uid(); new.treasurer_at := now();
  elsif old.status = 'requested' and new.status = 'rejected' and r in ('treasurer', 'chairman') then
    new.treasurer_id := auth.uid(); new.treasurer_at := now();
  elsif old.status = 'treasurer_ok' and new.status in ('approved', 'rejected') and r = 'chairman' then
    new.chairman_id := auth.uid(); new.chairman_at := now();
  elsif old.status = 'approved' and new.status = 'disbursed' and r in ('treasurer', 'chairman') then
    n_witness := greatest(jsonb_array_length(coalesce(new.witnesses, '[]'::jsonb)), signed_witnesses(old.id));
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

-- Wrong past entries can be deleted (with their repayments).
drop policy if exists loans_delete on loans;
create policy loans_delete on loans for delete using (is_historic and is_money_officer());

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function build_loan_doc(uuid) from public, authenticated;

-- Save a copy now for loans that were approved before this update.
select set_config('sathi.building_doc', 'on', false);
insert into loan_documents (loan_id, data)
select id, build_loan_doc(id) from loans where status in ('approved', 'disbursed', 'repaid')
on conflict (loan_id) do nothing;
select set_config('sathi.building_doc', 'off', false);
