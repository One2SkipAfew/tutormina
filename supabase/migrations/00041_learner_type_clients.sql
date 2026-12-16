-- ============================================================================
-- 00041: Learner type — "Clients" (coaching) vs "Students" (tutoring)
-- ============================================================================
-- People who book Coaches prefer to be called "Clients"; people who book Tutors
-- are still "Students". Both remain role = 'customer' for permissions — every RLS
-- policy, booking rule and trigger keys off that role, so we deliberately do NOT
-- add a new user_role enum value. Instead we record the label on the profile.
--
--   learner_type = 'student'  -> registered to book tutoring sessions
--   learner_type = 'client'   -> registered to book coaching sessions
--   learner_type = null       -> not a customer (tutor / coach / admin)
-- ============================================================================

alter table public.profiles
  add column if not exists learner_type text
  check (learner_type in ('student', 'client'));

comment on column public.profiles.learner_type is
  'For role = customer: ''client'' (books coaching) or ''student'' (books tutoring). Null for providers/admins.';

-- Backfill existing customers. Anyone whose bookings are exclusively with coaches
-- becomes a client; everyone else stays a student.
update public.profiles p
set learner_type = case
  when exists (
         select 1 from public.bookings b
         join public.profiles prov on prov.id = b.provider_id
         where b.customer_id = p.id and prov.role = 'coach'
       )
   and not exists (
         select 1 from public.bookings b
         join public.profiles prov on prov.id = b.provider_id
         where b.customer_id = p.id and prov.role <> 'coach'
       )
  then 'client'
  else 'student'
end
where p.role = 'customer' and p.learner_type is null;

-- Signup trigger: store learner_type from signup metadata for customers.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $function$
declare
  raw_role text;
  v_role user_role;
  v_status user_status;
  v_first_name text;
  v_last_name text;
  v_full_name text;
  v_learner_type text;
begin
  -- Get role from metadata, default to customer
  raw_role := coalesce(new.raw_user_meta_data->>'role', 'customer');

  -- Cast to enum
  begin
    v_role := raw_role::user_role;
  exception when invalid_text_representation then
    v_role := 'customer'::user_role;
  end;

  -- Customers and admins are approved immediately, tutors/coaches are pending
  if v_role in ('customer', 'admin') then
    v_status := 'approved'::user_status;
  else
    v_status := 'pending'::user_status;
  end if;

  -- Customers are either coaching clients or tutoring students (default: student,
  -- e.g. Google sign-ups, which can change it later from My Profile).
  if v_role = 'customer' then
    v_learner_type := case
      when new.raw_user_meta_data->>'learner_type' = 'client' then 'client'
      else 'student'
    end;
  else
    v_learner_type := null;
  end if;

  -- Handle Google OAuth name mapping
  v_first_name := new.raw_user_meta_data->>'first_name';
  v_last_name := new.raw_user_meta_data->>'last_name';
  v_full_name := coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name');

  if v_first_name is null and v_full_name is not null then
    v_full_name := trim(v_full_name);
    v_first_name := split_part(v_full_name, ' ', 1);
    if position(' ' in v_full_name) > 0 then
      v_last_name := ltrim(substring(v_full_name from position(' ' in v_full_name) + 1));
    else
      v_last_name := '';
    end if;
  end if;

  -- Insert profile
  insert into public.profiles (
    id, email, first_name, last_name, role, status, avatar_url, learner_type
  )
  values (
    new.id, new.email, coalesce(v_first_name, ''), coalesce(v_last_name, ''), v_role, v_status,
    new.raw_user_meta_data->>'avatar_url', v_learner_type
  )
  on conflict (id) do nothing;

  -- Insert provider_details if role is tutor or coach
  if v_role in ('tutor', 'coach') then
    insert into public.provider_details (profile_id, is_tutor, is_coach)
    values (
      new.id,
      v_role = 'tutor',
      v_role = 'coach'
    )
    on conflict (profile_id) do nothing;
  end if;

  return new;
end;
$function$;

-- Guard: learner_type only makes sense for customers. Users may switch between
-- 'student' and 'client' themselves (existing "update own profile" policy), but a
-- provider/admin profile can never carry one.
create or replace function public.enforce_learner_type()
returns trigger
language plpgsql
as $$
begin
  if new.role <> 'customer' then
    new.learner_type := null;
  elsif new.learner_type is null then
    new.learner_type := 'student';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_learner_type on public.profiles;
create trigger enforce_learner_type
  before insert or update of role, learner_type on public.profiles
  for each row execute function public.enforce_learner_type();

-- Reload PostgREST schema cache immediately so the new column is queryable without delay.
notify pgrst, 'reload schema';
