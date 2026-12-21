-- =====================================================================
-- 003: a designated chairman email. Whoever signs up (or has signed up)
-- with this email gets the chairman portal automatically. Matching is by
-- email, not by name, so nobody can claim it by typing a name.
-- Set it with:  update settings set chairman_email = 'someone@example.com' where id = 1;
-- Safe to run more than once.
-- =====================================================================
alter table settings add column if not exists chairman_email text;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare make_chair boolean;
begin
  select not exists (select 1 from profiles where role = 'chairman' and active)
      or exists (select 1 from settings where id = 1 and chairman_email is not null
                 and lower(trim(chairman_email)) = lower(new.email))
    into make_chair;
  insert into profiles (id, email, full_name, role, active, joined_on)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    case when make_chair then 'chairman'::member_role else 'member'::member_role end,
    make_chair,
    current_date
  );
  insert into member_private (member_id) values (new.id);
  return new;
end $$;

-- When the email is set or changed, promote that account if it already exists.
create or replace function apply_chairman_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.chairman_email is not null and new.chairman_email is distinct from old.chairman_email then
    update profiles set role = 'chairman', active = true
    where lower(email) = lower(trim(new.chairman_email));
  end if;
  return new;
end $$;
drop trigger if exists settings_chairman_email on settings;
create trigger settings_chairman_email after update of chairman_email on settings
  for each row execute function apply_chairman_email();
