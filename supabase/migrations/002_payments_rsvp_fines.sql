-- =====================================================================
-- 002: QR payments with receipts, due day 5 + late fees, meeting RSVP,
-- Rs 100 fine for missing a meeting without notice, attendance counts.
-- Safe to run more than once.
-- =====================================================================

-- ---------- settings ----------
alter table settings add column if not exists meeting_absence_fine numeric not null default 100;
alter table settings add column if not exists payment_qr_path text;
alter table settings add column if not exists payment_instructions text;
alter table settings alter column due_day_bs set default 5;
alter table settings alter column late_fees_enabled set default true;
-- Group decision (Dec 2026): pay by the 5th of each BS month, Rs 50/day late fee.
-- Only changes the old placeholder values, so re-running keeps later edits.
update settings set due_day_bs = 5, late_fees_enabled = true where id = 1 and due_day_bs = 15 and late_fees_enabled = false;

-- Money officers may update the QR / instructions; only the chairman the rest.
drop policy if exists settings_write on settings;
create policy settings_write on settings for update using (is_money_officer()) with check (is_money_officer());
create or replace function guard_settings_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_chairman() then
    if (to_jsonb(new) - 'payment_qr_path' - 'payment_instructions' - 'updated_at')
       is distinct from (to_jsonb(old) - 'payment_qr_path' - 'payment_instructions' - 'updated_at') then
      raise exception 'Only the chairman can change fund settings';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists settings_guard on settings;
create trigger settings_guard before update on settings for each row execute function guard_settings_update();

-- ---------- payment receipts ----------
create table if not exists payment_proofs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references profiles(id) on delete cascade,
  bs_year int not null,
  bs_month int not null check (bs_month between 1 and 12),
  amount numeric not null check (amount > 0),
  path text not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  reject_reason text
);
create unique index if not exists payment_proofs_one_open on payment_proofs(member_id, bs_year, bs_month) where status <> 'rejected';
alter table payment_proofs enable row level security;

create or replace function guard_proof() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.member_id <> auth.uid() and not is_money_officer() then raise exception 'Not allowed'; end if;
    new.status := 'pending'; new.submitted_at := now(); new.reviewed_by := null; new.reviewed_at := null;
    return new;
  end if;
  if not is_money_officer() then raise exception 'Only the treasurer can review receipts'; end if;
  if new.status <> old.status then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
  return new;
end $$;
drop trigger if exists payment_proofs_guard on payment_proofs;
create trigger payment_proofs_guard before insert or update on payment_proofs for each row execute function guard_proof();

drop policy if exists proofs_read on payment_proofs;
create policy proofs_read on payment_proofs for select using (member_id = auth.uid() or is_officer());
drop policy if exists proofs_insert on payment_proofs;
create policy proofs_insert on payment_proofs for insert with check (is_active_member() and member_id = auth.uid());
drop policy if exists proofs_update on payment_proofs;
create policy proofs_update on payment_proofs for update using (is_money_officer());
drop policy if exists proofs_delete on payment_proofs;
create policy proofs_delete on payment_proofs for delete using (member_id = auth.uid() and status = 'pending');

-- ---------- meeting RSVP ----------
create table if not exists meeting_rsvp (
  meeting_id uuid not null references meetings(id) on delete cascade,
  member_id uuid not null references profiles(id) on delete cascade,
  response text not null check (response in ('yes', 'no')),
  reason text,
  responded_at timestamptz not null default now(),
  primary key (meeting_id, member_id)
);
alter table meeting_rsvp enable row level security;

create or replace function guard_rsvp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from meetings where id = new.meeting_id and starts_at > now() and status in ('proposed', 'approved')) then
    raise exception 'You can only reply before the meeting starts';
  end if;
  new.responded_at := now();
  return new;
end $$;
drop trigger if exists meeting_rsvp_guard on meeting_rsvp;
create trigger meeting_rsvp_guard before insert or update on meeting_rsvp for each row execute function guard_rsvp();

drop policy if exists rsvp_read on meeting_rsvp;
create policy rsvp_read on meeting_rsvp for select using (is_active_member());
drop policy if exists rsvp_write on meeting_rsvp;
create policy rsvp_write on meeting_rsvp for insert with check (member_id = auth.uid() and is_active_member());
drop policy if exists rsvp_update on meeting_rsvp;
create policy rsvp_update on meeting_rsvp for update using (member_id = auth.uid()) with check (member_id = auth.uid());

-- ---------- fines ----------
create table if not exists fines (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references profiles(id) on delete cascade,
  kind text not null default 'meeting_absence',
  meeting_id uuid references meetings(id) on delete cascade,
  amount numeric not null check (amount >= 0),
  paid_on date,
  note text,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create unique index if not exists fines_one_per_meeting on fines(member_id, meeting_id) where kind = 'meeting_absence';
alter table fines enable row level security;
drop policy if exists fines_read on fines;
create policy fines_read on fines for select using (member_id = auth.uid() or is_officer());
drop policy if exists fines_write on fines;
create policy fines_write on fines for all using (is_money_officer()) with check (is_money_officer());

-- Attendance: "absent" with an earlier "not coming" reply counts as informed.
-- An absence without notice creates the meeting fine; any other status removes an unpaid one.
create or replace function attendance_fine() returns trigger
language plpgsql security definer set search_path = public as $$
declare fine numeric;
begin
  if tg_op = 'DELETE' then
    delete from fines where kind = 'meeting_absence' and meeting_id = old.meeting_id and member_id = old.member_id and paid_on is null;
    return old;
  end if;
  -- (replies are only accepted before the meeting starts, see guard_rsvp)
  if new.status = 'absent' and exists (select 1 from meeting_rsvp r
       where r.meeting_id = new.meeting_id and r.member_id = new.member_id and r.response = 'no') then
    new.status := 'absent_informed';
  end if;
  if new.status = 'absent' then
    select meeting_absence_fine into fine from settings where id = 1;
    if coalesce(fine, 0) > 0 then
      insert into fines (member_id, kind, meeting_id, amount, recorded_by)
      values (new.member_id, 'meeting_absence', new.meeting_id, fine, auth.uid())
      on conflict (member_id, meeting_id) where kind = 'meeting_absence' do nothing;
    end if;
  else
    delete from fines where kind = 'meeting_absence' and meeting_id = new.meeting_id and member_id = new.member_id and paid_on is null;
  end if;
  return new;
end $$;
drop trigger if exists attendance_fine_ins on attendance;
create trigger attendance_fine_ins before insert or update on attendance for each row execute function attendance_fine();
drop trigger if exists attendance_fine_del on attendance;
create trigger attendance_fine_del after delete on attendance for each row execute function attendance_fine();

-- Meetings attended by every member (everyone can see the counts).
create or replace function attendance_stats() returns table(member_id uuid, attended int, informed int, missed int, held int)
language sql stable security definer set search_path = public as $$
  select p.id,
    count(*) filter (where a.status = 'present')::int,
    count(*) filter (where a.status = 'absent_informed')::int,
    count(*) filter (where coalesce(a.status, 'absent') = 'absent')::int,
    count(m.id)::int
  from profiles p
  join meetings m on m.status = 'held' and (p.joined_on is null or m.starts_at::date >= p.joined_on)
  left join attendance a on a.meeting_id = m.id and a.member_id = p.id
  where p.active and is_active_member()
  group by p.id
$$;

-- Fund totals now include fines collected.
create or replace function fund_summary() returns json
language sql stable security definer set search_path = public as $$
  select case when not is_active_member() then null else json_build_object(
    'members', (select count(*) from profiles where active),
    'shares', (select coalesce(sum(amount), 0) from contributions where kind = 'share'),
    'monthly', (select coalesce(sum(amount), 0) from contributions where kind = 'monthly'),
    'late_fees', (select coalesce(sum(late_fee), 0) from contributions),
    'fines', (select coalesce(sum(amount), 0) from fines where paid_on is not null),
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

-- ---------- storage: QR (all members read) and receipts (owner + officers) ----------
insert into storage.buckets (id, name, public)
values ('fund-files', 'fund-files', false), ('receipts', 'receipts', false)
on conflict (id) do nothing;

drop policy if exists fundfiles_read on storage.objects;
create policy fundfiles_read on storage.objects for select using (bucket_id = 'fund-files' and is_active_member());
drop policy if exists fundfiles_write on storage.objects;
create policy fundfiles_write on storage.objects for insert with check (bucket_id = 'fund-files' and is_money_officer());
drop policy if exists fundfiles_delete on storage.objects;
create policy fundfiles_delete on storage.objects for delete using (bucket_id = 'fund-files' and is_money_officer());

drop policy if exists receipts_read on storage.objects;
create policy receipts_read on storage.objects for select
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or is_officer()));
drop policy if exists receipts_write on storage.objects;
create policy receipts_write on storage.objects for insert
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text and is_active_member());

-- Let the server/SQL editor update meetings without the secretary rules.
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

-- ---------- privileges for the new tables/functions ----------
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
