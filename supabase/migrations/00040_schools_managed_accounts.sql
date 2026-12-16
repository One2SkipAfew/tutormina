-- ============================================================================
-- TutorMina Schools — Admin-Managed Accounts & Username Login
-- ----------------------------------------------------------------------------
-- Allows school Super Admins (and unscoped Admins for non-admin roles) to
-- create user accounts directly with a username and password, share those
-- credentials, reset passwords, and manage memberships without requiring users
-- to self-register.
-- ============================================================================

-- Global 1-to-1 username mapping for managed school accounts.
-- Accessed by the backend (service role) during username login and account
-- management; users may read only their own row.
create table if not exists public.sch_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (length(trim(username)) >= 3),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists sch_accounts_username_lower_idx
  on public.sch_accounts (lower(username));

alter table public.sch_accounts enable row level security;

drop policy if exists "read own account" on public.sch_accounts;
create policy "read own account" on public.sch_accounts
  for select using (user_id = auth.uid());

grant select on public.sch_accounts to authenticated;

-- Ensure the backend service_role has access to all schools tables & enums
-- (required when auto_expose_new_tables is disabled).
grant usage on type public.sch_role, public.sch_cohort_kind, public.sch_gender, public.sch_period, public.sch_assessment_kind to service_role;
grant all on
  public.sch_accounts, public.sch_schools, public.sch_members, public.sch_cohorts,
  public.sch_role_assignments, public.sch_students, public.sch_cohort_students,
  public.sch_guardians, public.sch_invites, public.sch_courses, public.sch_course_plans,
  public.sch_assessments, public.sch_results, public.sch_report_cards, public.sch_resources,
  public.sch_conversations, public.sch_conversation_members, public.sch_messages, public.sch_live_classes
to service_role;

-- Store username on sch_members for convenient display and search in People & Roles.
alter table public.sch_members
  add column if not exists username text;

create index if not exists sch_members_school_username_idx
  on public.sch_members (school_id, lower(username));

-- Keep sch_register_school copying any existing username into the new school's member row.
create or replace function public.sch_register_school(
  p_name text, p_full_name text, p_email text default null, p_phone text default null, p_address text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_school uuid;
  v_username text;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'School name is required.'; end if;

  select username into v_username from sch_accounts where user_id = auth.uid();

  insert into sch_schools (name, email, phone, address, created_by)
  values (trim(p_name), p_email, p_phone, p_address, auth.uid())
  returning id into v_school;

  insert into sch_members (school_id, user_id, full_name, username, email, phone)
  values (v_school, auth.uid(), coalesce(p_full_name, ''), v_username,
          (select email from auth.users where id = auth.uid()), p_phone);

  insert into sch_role_assignments (school_id, user_id, role) values (v_school, auth.uid(), 'super_admin');
  return v_school;
end;
$$;
