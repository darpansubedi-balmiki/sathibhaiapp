-- =====================================================================
-- 006: Each member can save their signature in their profile.
-- It is kept with the private details (only the member and the chairman
-- can read it), and only the member can change it. When they sign a loan
-- request or agree to be a witness, the app offers the saved signature.
-- Safe to run more than once.
-- =====================================================================

alter table member_private add column if not exists signature text;
alter table member_private add column if not exists signature_updated_at timestamptz;

create or replace function guard_private_signature() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.signature is not distinct from old.signature then return new; end if;
  if tg_op = 'INSERT' and new.signature is null then return new; end if;
  if auth.uid() is not null and auth.uid() <> new.member_id then
    raise exception 'Only the member can change their own signature';
  end if;
  if new.signature is not null and new.signature not like 'data:image/png;base64,%' then
    raise exception 'Signature must be a PNG image';
  end if;
  new.signature_updated_at := case when new.signature is null then null else now() end;
  return new;
end $$;
drop trigger if exists member_private_signature on member_private;
create trigger member_private_signature before insert or update on member_private
  for each row execute function guard_private_signature();

-- Same loan-agreement functions as 005, with the builder locked so only the
-- trigger can use it (repeated here so it is safe whatever order things were run).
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

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
