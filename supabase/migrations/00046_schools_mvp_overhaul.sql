-- ============================================================================
-- TutorMina Schools — Full MVP Overhaul
-- ----------------------------------------------------------------------------
-- Adds:
-- 1. Extended school registration, DBE EMIS / Reg No, addresses, certificate,
--    primary contact, approval workflow (shared with TutorMina Admin), and
--    first-login onboarding (emblem, RGB colours, font, gender policy,
--    organogram, Primary 000-7 / High 8-12 phase).
-- 2. Forced first-login password reset (sch_accounts.must_reset_password).
-- 3. Student & Class Rep roles, strict role caps (max 2 Super Admins, max 5
--    Admins per school), and Admin visibility isolation (Admins can see Super
--    Admins and staff/learners, never other Admins).
-- 4. Flexible Classes & Extra-Murals (schedules, teacher/coach headshots),
--    expanded Class List (middle name, age, sex, parent details, student/parent
--    account links, recorded member_title, Class Rep flags).
-- 5. Learning Zone Syllabus & Landmarks (week/month/term/quarter/semi-annual/
--    year, per-student assignment, results + attachments, opt-in reminders).
-- 6. Teacher's Room staging workspace (PDF/Word/Excel/OCR/STT/TTS, highlights,
--    notes, spreadsheet grid) and strict class/student-scoped Resources & RLS.
-- 7. Class Representative-only student/parent messaging to teachers/coaches.
-- ============================================================================

-- 1. Extend sch_role enum
alter type public.sch_role add value if not exists 'student';
alter type public.sch_role add value if not exists 'class_rep';

-- 2. Expand sch_schools
alter table public.sch_schools
  add column if not exists trading_name text,
  add column if not exists school_phase text not null default 'primary'
    check (school_phase in ('primary', 'high')),
  add column if not exists ownership_type text not null default 'public'
    check (ownership_type in ('public', 'private')),
  add column if not exists emis_or_reg_number text,
  add column if not exists office_phone text,
  add column if not exists admin_phone text,
  add column if not exists street_address jsonb not null default '{}'::jsonb,
  add column if not exists postal_same_as_street boolean not null default true,
  add column if not exists postal_address jsonb not null default '{}'::jsonb,
  add column if not exists registration_cert_path text,
  add column if not exists primary_contact jsonb not null default '{}'::jsonb,
  add column if not exists approval_status text not null default 'approved'
    check (approval_status in ('pending', 'approved', 'declined')),
  add column if not exists approval_reason text,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists submitted_at timestamptz default now(),
  add column if not exists onboarding_completed boolean not null default false,
  add column if not exists primary_color_rgb text,
  add column if not exists secondary_color_rgb text,
  add column if not exists font_family text default 'Inter',
  add column if not exists identity_notes text,
  add column if not exists identity_doc_path text,
  add column if not exists gender_policy text
    check (gender_policy is null or gender_policy in ('boys_only', 'girls_only', 'mixed')),
  add column if not exists mixed_class_policy text
    check (mixed_class_policy is null or mixed_class_policy in ('mixed_classes', 'separate_classes')),
  add column if not exists organogram jsonb not null default '{}'::jsonb;

-- Keep existing demo school ready to use out of the box
update public.sch_schools
set onboarding_completed = true,
    approval_status = 'approved'
where name ilike '%Demo%';

create index if not exists sch_schools_name_lower_idx on public.sch_schools (lower(name));
create index if not exists sch_schools_trading_lower_idx on public.sch_schools (lower(trading_name));
create index if not exists sch_schools_approval_status_idx on public.sch_schools (approval_status);

-- 3. Expand sch_accounts & sch_members
alter table public.sch_accounts
  add column if not exists must_reset_password boolean not null default false;

alter table public.sch_members
  add column if not exists first_name text,
  add column if not exists middle_name text,
  add column if not exists last_name text,
  add column if not exists member_title text
    check (member_title is null or member_title in ('super_admin', 'admin', 'teacher', 'coach', 'student', 'parent')),
  add column if not exists id_passport text,
  add column if not exists avatar_url text;

-- 4. Expand sch_cohorts, sch_students & sch_cohort_students
alter table public.sch_cohorts
  add column if not exists subject text,
  add column if not exists teacher_id uuid references auth.users(id) on delete set null,
  add column if not exists schedules jsonb not null default '[]'::jsonb;

alter table public.sch_students
  add column if not exists middle_name text,
  add column if not exists age int,
  add column if not exists sex text,
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists parent_first_name text,
  add column if not exists parent_last_name text,
  add column if not exists parent_phone text,
  add column if not exists parent_email text,
  add column if not exists parent_user_id uuid references auth.users(id) on delete set null,
  add column if not exists account_holder_title text not null default 'student'
    check (account_holder_title in ('student', 'parent'));

create index if not exists sch_students_user_id_idx on public.sch_students (user_id);
create index if not exists sch_students_parent_user_id_idx on public.sch_students (parent_user_id);

alter table public.sch_cohort_students
  add column if not exists is_student_rep boolean not null default false,
  add column if not exists is_parent_rep boolean not null default false;

-- 5. Enforce Super Admin (max 2) and Admin (max 5) caps per school
create or replace function public.sch_enforce_role_caps()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  if new.role::text = 'super_admin' then
    select count(distinct user_id) into v_count
    from public.sch_role_assignments
    where school_id = new.school_id
      and role::text = 'super_admin'
      and user_id <> new.user_id;
    if v_count >= 2 then
      raise exception 'A school may have at most 2 Super Admins.';
    end if;
  elsif new.role::text = 'admin' then
    select count(distinct user_id) into v_count
    from public.sch_role_assignments
    where school_id = new.school_id
      and role::text = 'admin'
      and user_id <> new.user_id;
    if v_count >= 5 then
      raise exception 'A school may have at most 5 Admins.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sch_enforce_role_caps on public.sch_role_assignments;
create trigger trg_sch_enforce_role_caps
  before insert or update on public.sch_role_assignments
  for each row execute function public.sch_enforce_role_caps();

-- 6. Learning Zone Syllabus & Landmarks
create table if not exists public.sch_landmarks (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  cohort_id uuid not null references public.sch_cohorts(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  horizon text not null default 'week'
    check (horizon in ('week', 'month', 'term', 'quarter', 'semi_annual', 'year')),
  landmark_type text not null default 'benchmark'
    check (landmark_type in ('benchmark', 'deadline', 'submission', 'test', 'exam', 'practical')),
  title text not null,
  start_date date,
  due_date date,
  notes text,
  attachment_path text,
  attachment_name text,
  reminder_opt_in boolean not null default false,
  reminder_days_before int not null default 1,
  reminder_last_sent_at timestamptz,
  assign_all boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists sch_landmarks_cohort_idx on public.sch_landmarks (cohort_id, due_date);
create index if not exists sch_landmarks_teacher_idx on public.sch_landmarks (teacher_id, due_date);

create table if not exists public.sch_landmark_assignments (
  id uuid primary key default gen_random_uuid(),
  landmark_id uuid not null references public.sch_landmarks(id) on delete cascade,
  student_id uuid not null references public.sch_students(id) on delete cascade,
  status text not null default 'upcoming'
    check (status in ('upcoming', 'in_progress', 'completed')),
  result_score numeric,
  max_score numeric default 100,
  result_text text,
  result_file_path text,
  result_file_name text,
  released boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (landmark_id, student_id)
);
create index if not exists sch_landmark_assignments_student_idx on public.sch_landmark_assignments (student_id);

-- 7. Teacher's Room Staging Area & Per-Student Resource Shares
create table if not exists public.sch_staging_materials (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  cohort_id uuid references public.sch_cohorts(id) on delete set null,
  title text not null,
  source_kind text not null default 'text'
    check (source_kind in ('text', 'pdf', 'word', 'excel', 'image_ocr', 'audio_stt')),
  original_file_name text,
  original_file_path text,
  content_text text not null default '',
  highlights jsonb not null default '[]'::jsonb,
  teacher_notes text not null default '',
  spreadsheet_data jsonb,
  ai_summary text,
  ai_insights jsonb not null default '[]'::jsonb,
  ai_topics jsonb not null default '[]'::jsonb,
  shared_resource_id uuid references public.sch_resources(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists sch_staging_materials_owner_idx on public.sch_staging_materials (school_id, owner_id, updated_at desc);

create table if not exists public.sch_resource_shares (
  resource_id uuid not null references public.sch_resources(id) on delete cascade,
  student_id uuid not null references public.sch_students(id) on delete cascade,
  primary key (resource_id, student_id)
);
create index if not exists sch_resource_shares_student_idx on public.sch_resource_shares (student_id);

-- Allow additional resource categories (study_material, past_paper, notes, spreadsheet, etc.)
-- (category on sch_resources is free text; add cohort/shared metadata columns if helpful)
alter table public.sch_resources
  add column if not exists mime_type text;

-- 8. Helper functions for platform admin, student/parent link, cohort management, and Class Rep
create or replace function public.sch_is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role::text = 'admin' and status::text = 'approved'
  );
$$;

-- True if caller is the student themselves OR a linked parent/guardian of p_student
create or replace function public.sch_is_student_or_parent(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sch_students s
    where s.id = p_student and (s.user_id = auth.uid() or s.parent_user_id = auth.uid())
  )
  or exists (
    select 1 from public.sch_guardians g
    where g.student_id = p_student and g.user_id = auth.uid()
  );
$$;

-- Keep sch_is_guardian covering student_user_id / parent_user_id as well so existing queries work seamlessly
create or replace function public.sch_is_guardian(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.sch_is_student_or_parent(p_student);
$$;

create or replace function public.sch_is_cohort_learner_or_parent(p_cohort uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.sch_cohort_students cs
    where cs.cohort_id = p_cohort
      and public.sch_is_student_or_parent(cs.student_id)
  );
$$;

create or replace function public.sch_is_cohort_parent(p_cohort uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.sch_is_cohort_learner_or_parent(p_cohort);
$$;

-- Update sch_user_manages_cohort so c.teacher_id also grants management of that class/extra-mural
create or replace function public.sch_user_manages_cohort(p_user uuid, p_cohort uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sch_cohorts c
    where c.id = p_cohort and c.teacher_id = p_user
  )
  or exists (
    select 1
    from public.sch_cohorts c
    join public.sch_role_assignments a on a.school_id = c.school_id and a.user_id = p_user
    where c.id = p_cohort and (
      a.role::text = 'super_admin'
      or (a.role::text = 'admin' and a.cohort_id is null and a.grade is null and a.sport is null)
      or (a.role::text in ('admin', 'teacher', 'coach') and a.cohort_id = c.id)
      or (a.role::text in ('admin', 'teacher') and a.cohort_id is null and c.kind = 'class' and a.grade = c.grade)
      or (a.role::text in ('admin', 'coach') and a.cohort_id is null and c.kind = 'team' and a.sport = c.sport)
    )
  );
$$;

create or replace function public.sch_is_class_rep(p_school uuid, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sch_role_assignments a
    where a.school_id = p_school and a.user_id = p_user and a.role::text = 'class_rep'
  )
  or exists (
    select 1
    from public.sch_cohort_students cs
    join public.sch_students s on s.id = cs.student_id
    where s.school_id = p_school
      and (
        (cs.is_student_rep and s.user_id = p_user)
        or (cs.is_parent_rep and (s.parent_user_id = p_user or exists (
              select 1 from public.sch_guardians g where g.student_id = s.id and g.user_id = p_user
            )))
      )
  );
$$;

-- Check if target user holds an 'admin' role (and NOT 'super_admin') in p_school
create or replace function public.sch_user_is_non_super_admin(p_school uuid, p_target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sch_role_assignments
    where school_id = p_school and user_id = p_target and role::text = 'admin'
  )
  and not exists (
    select 1 from public.sch_role_assignments
    where school_id = p_school and user_id = p_target and role::text = 'super_admin'
  );
$$;

-- Strict resource audience check: Students & Parents ONLY see resources specifically shared
-- with their class (audience = 'cohort') or specifically shared with them (audience = 'student'
-- or in sch_resource_shares). Never general 'school' / 'staff' / other classes' materials.
create or replace function public.sch_can_see_audience(
  p_school uuid, p_audience text, p_grade text, p_cohort uuid, p_student uuid, p_owner uuid, p_resource_id uuid default null
) returns boolean language sql stable security definer set search_path = public as $$
  select
    p_owner = auth.uid()
    or public.sch_is_leader(p_school)
    or (public.sch_is_staff(p_school) and (
         p_audience in ('school', 'staff', 'parents', 'grade')
         or (p_audience = 'cohort' and public.sch_manages_cohort(p_cohort))
         or (p_audience = 'student' and public.sch_manages_student(p_student))
       ))
    or (public.sch_is_member(p_school) and not public.sch_is_staff(p_school) and (
         (p_audience = 'cohort' and p_cohort is not null and public.sch_is_cohort_learner_or_parent(p_cohort)
          and (
            p_resource_id is null
            or not exists (select 1 from public.sch_resource_shares rs where rs.resource_id = p_resource_id)
            or exists (
              select 1 from public.sch_resource_shares rs
              where rs.resource_id = p_resource_id and public.sch_is_student_or_parent(rs.student_id)
            )
          ))
      or (p_audience = 'student' and p_student is not null and public.sch_is_student_or_parent(p_student))
      or (p_resource_id is not null and exists (
            select 1 from public.sch_resource_shares rs
            where rs.resource_id = p_resource_id and public.sch_is_student_or_parent(rs.student_id)
          ))
    ));
$$;

-- 9. Update RLS Policies
-- Schools: platform admins can also read and review school applications
drop policy if exists "members read school" on public.sch_schools;
drop policy if exists "members or platform admin read school" on public.sch_schools;
create policy "members or platform admin read school" on public.sch_schools
  for select using (public.sch_is_member(id) or created_by = auth.uid() or public.sch_is_platform_admin());

drop policy if exists "super admin updates school" on public.sch_schools;
drop policy if exists "super admin or platform admin updates school" on public.sch_schools;
create policy "super admin or platform admin updates school" on public.sch_schools
  for update using (
    public.sch_has_role(id, array['super_admin']::public.sch_role[])
    or public.sch_is_platform_admin()
  );

-- Members: Super Admins see all; Admins see Super Admins, themselves, and non-admin users (NEVER other Admins);
-- Teachers/Coaches see staff and their students/parents; Students/Parents see themselves and their teachers/coaches.
drop policy if exists "admins manage members" on public.sch_members;
drop policy if exists "super admins manage members" on public.sch_members;
create policy "super admins manage members" on public.sch_members for all
  using (public.sch_has_role(school_id, array['super_admin']::public.sch_role[]))
  with check (public.sch_has_role(school_id, array['super_admin']::public.sch_role[]));

drop policy if exists "admins write non-admin members" on public.sch_members;
create policy "admins write non-admin members" on public.sch_members for insert
  with check (
    public.sch_has_role(school_id, array['admin']::public.sch_role[])
    and (member_title is null or member_title in ('teacher', 'coach', 'student', 'parent'))
  );

drop policy if exists "admins update non-admin members" on public.sch_members;
create policy "admins update non-admin members" on public.sch_members for update
  using (
    public.sch_has_role(school_id, array['admin']::public.sch_role[])
    and not public.sch_user_is_non_super_admin(school_id, sch_members.user_id)
    and not exists (
      select 1 from public.sch_role_assignments ra
      where ra.school_id = sch_members.school_id and ra.user_id = sch_members.user_id and ra.role::text = 'super_admin'
    )
  );

drop policy if exists "admins delete non-admin members" on public.sch_members;
create policy "admins delete non-admin members" on public.sch_members for delete
  using (
    public.sch_has_role(school_id, array['admin']::public.sch_role[])
    and not public.sch_user_is_non_super_admin(school_id, sch_members.user_id)
    and not exists (
      select 1 from public.sch_role_assignments ra
      where ra.school_id = sch_members.school_id and ra.user_id = sch_members.user_id and ra.role::text = 'super_admin'
    )
  );

drop policy if exists "read members" on public.sch_members;
create policy "read members" on public.sch_members for select using (
  user_id = auth.uid()
  or public.sch_is_platform_admin()
  or public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  or (
    public.sch_has_role(school_id, array['admin']::public.sch_role[])
    and not public.sch_user_is_non_super_admin(school_id, sch_members.user_id)
  )
  or (
    public.sch_has_role(school_id, array['teacher', 'coach']::public.sch_role[])
    and not public.sch_user_is_non_super_admin(school_id, sch_members.user_id)
  )
  or (
    public.sch_is_member(school_id)
    and exists (
      select 1 from public.sch_cohorts c
      where c.school_id = sch_members.school_id
        and c.teacher_id = sch_members.user_id
        and public.sch_is_cohort_learner_or_parent(c.id)
    )
  )
);

-- Role assignments: Admins cannot view other Admins' role assignments
drop policy if exists "read roles" on public.sch_role_assignments;
create policy "read roles" on public.sch_role_assignments for select using (
  user_id = auth.uid()
  or public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  or (
    public.sch_is_member(school_id)
    and not (
      role::text = 'admin'
      and not public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
    )
  )
);

drop policy if exists "admins insert roles" on public.sch_role_assignments;
create policy "admins insert roles" on public.sch_role_assignments for insert with check (
  public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  or (
    public.sch_has_role(school_id, array['admin']::public.sch_role[])
    and role::text in ('teacher', 'coach', 'parent', 'student', 'class_rep')
  )
  or (
    public.sch_has_role(school_id, array['teacher', 'coach']::public.sch_role[])
    and role::text in ('parent', 'student', 'class_rep')
  )
);

drop policy if exists "admins delete roles" on public.sch_role_assignments;
create policy "admins delete roles" on public.sch_role_assignments for delete using (
  public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  or (
    public.sch_has_role(school_id, array['admin']::public.sch_role[])
    and role::text in ('teacher', 'coach', 'parent', 'student', 'class_rep')
  )
  or (
    public.sch_has_role(school_id, array['teacher', 'coach']::public.sch_role[])
    and role::text in ('class_rep')
  )
);

-- Students: allow coaches as well as teachers/admins to add & manage students in their cohorts
drop policy if exists "staff add students" on public.sch_students;
create policy "staff add students" on public.sch_students for insert with check (
  public.sch_has_role(school_id, array['super_admin', 'admin', 'teacher', 'coach']::public.sch_role[])
);

-- Resources policy updated to pass resources.id into sch_can_see_audience
drop policy if exists "read resources" on public.sch_resources;
create policy "read resources" on public.sch_resources for select using (
  public.sch_can_see_audience(school_id, audience, audience_grade, audience_cohort_id, audience_student_id, uploaded_by, id)
);

-- RLS for new tables: sch_landmarks, sch_landmark_assignments, sch_staging_materials, sch_resource_shares
-- Use SECURITY DEFINER helpers so cross-table checks never trigger RLS recursion.
create or replace function public.sch_user_assigned_to_landmark(p_landmark uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sch_landmark_assignments la
    where la.landmark_id = p_landmark
      and public.sch_is_student_or_parent(la.student_id)
  );
$$;

create or replace function public.sch_manages_landmark(p_landmark uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sch_landmarks l
    where l.id = p_landmark
      and (l.teacher_id = auth.uid() or public.sch_manages_cohort(l.cohort_id) or public.sch_is_leader(l.school_id))
  );
$$;

create or replace function public.sch_manages_resource(p_resource uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sch_resources r
    where r.id = p_resource and (r.uploaded_by = auth.uid() or public.sch_is_staff(r.school_id))
  );
$$;

alter table public.sch_landmarks enable row level security;
alter table public.sch_landmark_assignments enable row level security;
alter table public.sch_staging_materials enable row level security;
alter table public.sch_resource_shares enable row level security;

drop policy if exists "read landmarks" on public.sch_landmarks;
create policy "read landmarks" on public.sch_landmarks for select using (
  teacher_id = auth.uid()
  or public.sch_manages_cohort(cohort_id)
  or public.sch_is_leader(school_id)
  or (assign_all and public.sch_is_cohort_learner_or_parent(cohort_id))
  or public.sch_user_assigned_to_landmark(id)
);

drop policy if exists "manage landmarks" on public.sch_landmarks;
create policy "manage landmarks" on public.sch_landmarks for all
  using (teacher_id = auth.uid() or public.sch_manages_cohort(cohort_id) or public.sch_is_leader(school_id))
  with check (teacher_id = auth.uid() or public.sch_manages_cohort(cohort_id) or public.sch_is_leader(school_id));

drop policy if exists "read landmark assignments" on public.sch_landmark_assignments;
create policy "read landmark assignments" on public.sch_landmark_assignments for select using (
  public.sch_is_student_or_parent(student_id)
  or public.sch_manages_landmark(landmark_id)
);

drop policy if exists "manage landmark assignments" on public.sch_landmark_assignments;
create policy "manage landmark assignments" on public.sch_landmark_assignments for all
  using (public.sch_manages_landmark(landmark_id))
  with check (public.sch_manages_landmark(landmark_id));

drop policy if exists "owner manages staging materials" on public.sch_staging_materials;
create policy "owner manages staging materials" on public.sch_staging_materials for all
  using (owner_id = auth.uid() or public.sch_has_role(school_id, array['super_admin']::public.sch_role[]))
  with check (
    (owner_id = auth.uid() and public.sch_is_staff(school_id))
    or public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  );

drop policy if exists "read resource shares" on public.sch_resource_shares;
create policy "read resource shares" on public.sch_resource_shares for select using (
  public.sch_is_student_or_parent(student_id)
  or public.sch_manages_resource(resource_id)
);

drop policy if exists "staff manage resource shares" on public.sch_resource_shares;
create policy "staff manage resource shares" on public.sch_resource_shares for all
  using (public.sch_manages_resource(resource_id))
  with check (public.sch_manages_resource(resource_id));

-- Storage: allow TutorMina platform admins to view school registration certificates in school-files
drop policy if exists "school members read school files" on storage.objects;
create policy "school members read school files" on storage.objects for select to authenticated
  using (
    bucket_id = 'school-files'
    and (
      public.sch_is_platform_admin()
      or public.sch_is_member(((storage.foldername(name))[1])::uuid)
    )
  );

-- 10. Strict Class Representative Messaging Rule
create or replace function public.sch_start_conversation(
  p_school uuid, p_recipients uuid[], p_subject text, p_body text, p_student uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_conv uuid;
  v_recipient uuid;
begin
  if not public.sch_is_member(p_school) then
    raise exception 'You are not part of this school.';
  end if;
  if coalesce(array_length(p_recipients, 1), 0) = 0 then
    raise exception 'Choose who to send the message to.';
  end if;
  if coalesce(trim(p_body), '') = '' then
    raise exception 'Please write a message.';
  end if;

  -- Students & Parents may ONLY message teachers/coaches if they are a Class Representative
  if not public.sch_is_staff(p_school) and not public.sch_is_class_rep(p_school, auth.uid()) then
    raise exception 'Only Class Representatives can send messages to teachers and coaches.';
  end if;

  foreach v_recipient in array p_recipients loop
    if not exists (select 1 from public.sch_members where school_id = p_school and user_id = v_recipient) then
      raise exception 'One of the recipients is not part of this school.';
    end if;
    if not public.sch_is_staff(p_school) and not exists (
      select 1 from public.sch_role_assignments
      where school_id = p_school and user_id = v_recipient and role::text in ('super_admin', 'admin', 'teacher', 'coach')
    ) then
      raise exception 'Class Representatives can only message teachers, coaches, and school admins.';
    end if;
  end loop;

  insert into public.sch_conversations (school_id, subject, student_id, created_by)
  values (p_school, coalesce(nullif(trim(p_subject), ''), 'Message'), p_student, auth.uid())
  returning id into v_conv;

  insert into public.sch_conversation_members (conversation_id, user_id, last_read_at)
  values (v_conv, auth.uid(), now());

  insert into public.sch_conversation_members (conversation_id, user_id)
  select v_conv, r from unnest(p_recipients) r where r <> auth.uid()
  on conflict do nothing;

  insert into public.sch_messages (conversation_id, sender_id, body)
  values (v_conv, auth.uid(), trim(p_body));

  return v_conv;
end;
$$;

drop policy if exists "send messages" on public.sch_messages;
create policy "send messages" on public.sch_messages for insert with check (
  sender_id = auth.uid()
  and public.sch_in_conversation(conversation_id)
  and exists (
    select 1 from public.sch_conversations c
    where c.id = conversation_id
      and (public.sch_is_staff(c.school_id) or public.sch_is_class_rep(c.school_id, auth.uid()))
  )
);

-- 11. Grants for authenticated and service_role
grant select, insert, update, delete on
  public.sch_landmarks, public.sch_landmark_assignments,
  public.sch_staging_materials, public.sch_resource_shares
to authenticated;

grant all on
  public.sch_landmarks, public.sch_landmark_assignments,
  public.sch_staging_materials, public.sch_resource_shares
to service_role;
