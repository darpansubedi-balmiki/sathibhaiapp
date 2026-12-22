-- =====================================================================
-- 004: Loan witnesses sign in the app, borrower signs, cheque photo.
-- Order: borrower requests (signature + cheque photo + 2 witnesses)
--        -> both witnesses sign -> treasurer recommends -> chairman approves.
-- Safe to run more than once.
-- =====================================================================

alter table loans add column if not exists borrower_signature text;      -- PNG data URL from the signature pad
alter table loans add column if not exists borrower_signed_at timestamptz;
alter table loans add column if not exists cheque_photo_path text;        -- in the loan-docs bucket

create table if not exists loan_witnesses (
  loan_id uuid not null references loans(id) on delete cascade,
  member_id uuid not null references profiles(id),
  status text not null default 'pending' check (status in ('pending', 'signed', 'declined')),
  signature text,               -- PNG data URL
  signed_at timestamptz,
  decline_reason text,
  created_at timestamptz not null default now(),
  primary key (loan_id, member_id)
);
create index if not exists loan_witnesses_member on loan_witnesses(member_id);
alter table loan_witnesses enable row level security;

-- Helpers (security definer, so policies on loans and loan_witnesses don't loop).
create or replace function loan_owner(l uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select member_id from loans where id = l $$;

create or replace function is_loan_witness(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from loan_witnesses where loan_id = l and member_id = auth.uid()) $$;

create or replace function signed_witnesses(l uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from loan_witnesses where loan_id = l and status = 'signed' $$;

-- Witnesses can read the loan they are asked to sign.
drop policy if exists loans_read on loans;
create policy loans_read on loans for select
  using (member_id = auth.uid() or guarantor_id = auth.uid() or is_officer() or is_loan_witness(id));

drop policy if exists lw_read on loan_witnesses;
create policy lw_read on loan_witnesses for select
  using (member_id = auth.uid() or loan_owner(loan_id) = auth.uid() or is_officer());
drop policy if exists lw_insert on loan_witnesses;
create policy lw_insert on loan_witnesses for insert
  with check (is_active_member() and (loan_owner(loan_id) = auth.uid() or is_money_officer()));
drop policy if exists lw_update on loan_witnesses;
create policy lw_update on loan_witnesses for update
  using (member_id = auth.uid());
drop policy if exists lw_delete on loan_witnesses;
create policy lw_delete on loan_witnesses for delete
  using (loan_owner(loan_id) = auth.uid() or is_money_officer());

create or replace function guard_loan_witness() returns trigger
language plpgsql security definer set search_path = public as $$
declare l loans; lid uuid := coalesce(new.loan_id, old.loan_id);
begin
  if auth.uid() is null then return coalesce(new, old); end if;  -- server / SQL editor
  select * into l from loans where id = lid;
  if l.status <> 'requested' then
    raise exception 'Witnesses can only change while the request is waiting for them';
  end if;

  if tg_op = 'INSERT' then
    if new.member_id = l.member_id then raise exception 'You cannot be your own witness'; end if;
    if new.member_id = l.guarantor_id then raise exception 'The guarantor cannot also be a witness'; end if;
    if not exists (select 1 from profiles where id = new.member_id and active) then
      raise exception 'Witness must be an active member';
    end if;
    if (select count(*) from loan_witnesses where loan_id = new.loan_id) >= 3 then
      raise exception 'A loan can have at most 3 witnesses';
    end if;
    new.status := 'pending'; new.signature := null; new.signed_at := null; new.decline_reason := null;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'signed' and not is_money_officer() then
      raise exception 'A witness who has signed cannot be removed';
    end if;
    return old;
  end if;

  -- UPDATE: only the witness, only to sign or decline, once.
  if new.loan_id <> old.loan_id or new.member_id <> old.member_id then raise exception 'Not allowed'; end if;
  if old.member_id <> auth.uid() then raise exception 'Only the witness can sign'; end if;
  if old.status = 'signed' then raise exception 'Already signed'; end if;
  if new.status = 'signed' then
    if coalesce(new.signature, '') not like 'data:image/png;base64,%' then raise exception 'Please sign first'; end if;
    new.signed_at := now(); new.decline_reason := null;
  elsif new.status = 'declined' then
    new.signature := null; new.signed_at := null;
  else
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
drop trigger if exists loan_witnesses_guard on loan_witnesses;
create trigger loan_witnesses_guard before insert or update or delete on loan_witnesses
  for each row execute function guard_loan_witness();

-- Loan workflow, now with the witness step before the treasurer.
create or replace function guard_loan_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare r member_role := my_role(); s settings; n_witness int;
begin
  select * into s from settings where id = 1;
  new.updated_at := now();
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

-- Cheque photos: the borrower's own folder; read by the borrower and the treasurer/chairman.
insert into storage.buckets (id, name, public) values ('loan-docs', 'loan-docs', false)
on conflict (id) do nothing;
drop policy if exists loandocs_read on storage.objects;
create policy loandocs_read on storage.objects for select
  using (bucket_id = 'loan-docs' and ((storage.foldername(name))[1] = auth.uid()::text or is_money_officer()));
drop policy if exists loandocs_write on storage.objects;
create policy loandocs_write on storage.objects for insert
  with check (bucket_id = 'loan-docs' and (storage.foldername(name))[1] = auth.uid()::text and is_active_member());

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
