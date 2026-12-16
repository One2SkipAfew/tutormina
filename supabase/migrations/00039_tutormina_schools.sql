-- ============================================================================
-- TutorMina Schools
-- ----------------------------------------------------------------------------
-- A school-facing LMS that lives in the same Supabase project as TutorMina.
-- Every object is prefixed `sch_` so it never collides with the marketplace
-- tables, and nothing here alters an existing TutorMina table.
--
-- Roles (per school, a person may hold several):
--   super_admin  whole school, can grant admin
--   admin        whole school when unscoped, or scoped to a grade / sport / cohort
--   teacher      scoped to a grade (optionally a subject) or a specific class
--   coach        scoped to a sport or a specific team (sport + age group + boys/girls)
--   parent       sees only the children linked to them in sch_guardians
-- ============================================================================

create type public.sch_role as enum ('super_admin', 'admin', 'teacher', 'coach', 'parent');
create type public.sch_cohort_kind as enum ('class', 'team');
create type public.sch_gender as enum ('boys', 'girls', 'mixed');
create type public.sch_period as enum ('week', 'month', 'term', 'biannual', 'annual');
create type public.sch_assessment_kind as enum ('test', 'assessment', 'assignment', 'project', 'exam', 'practical');

-- ---------------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------------

create table public.sch_schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  address text,
  motto text,
  logo_url text,
  academic_year int not null default extract(year from now())::int,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- One row per person per school. Display details live here (not in profiles) so
-- school users never depend on the marketplace's profile visibility rules.
create table public.sch_members (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  phone text,
  created_at timestamptz not null default now(),
  unique (school_id, user_id)
);

-- Classes (grade + class label) and sports teams (sport + age group + boys/girls).
create table public.sch_cohorts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  kind public.sch_cohort_kind not null,
  name text not null,
  grade text,          -- classes: "Grade 5"
  class_label text,    -- classes: "5B"
  sport text,          -- teams:   "Rugby"
  age_group text,      -- teams:   "U13"
  gender public.sch_gender, -- teams: boys / girls / mixed
  created_at timestamptz not null default now()
);
create index on public.sch_cohorts (school_id, kind);

create table public.sch_role_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.sch_role not null,
  cohort_id uuid references public.sch_cohorts(id) on delete cascade,
  grade text,
  sport text,
  subject text,
  created_at timestamptz not null default now()
);
create index on public.sch_role_assignments (user_id);
create index on public.sch_role_assignments (school_id, role);

create table public.sch_students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  first_name text not null,
  last_name text not null,
  grade text,
  student_number text,
  date_of_birth date,
  gender text,
  notes text,
  created_at timestamptz not null default now()
);
create index on public.sch_students (school_id, grade);

create table public.sch_cohort_students (
  cohort_id uuid not null references public.sch_cohorts(id) on delete cascade,
  student_id uuid not null references public.sch_students(id) on delete cascade,
  primary key (cohort_id, student_id)
);
create index on public.sch_cohort_students (student_id);

create table public.sch_guardians (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  student_id uuid not null references public.sch_students(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  relationship text default 'Parent',
  unique (student_id, user_id)
);
create index on public.sch_guardians (user_id);

-- Invites let an admin add someone by email before they have an account. On sign-in
-- the person calls sch_claim_invites() and the roles/children are attached.
create table public.sch_invites (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role public.sch_role not null,
  cohort_id uuid references public.sch_cohorts(id) on delete cascade,
  grade text,
  sport text,
  subject text,
  student_id uuid references public.sch_students(id) on delete cascade,
  relationship text,
  invited_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.sch_invites (lower(email)) where accepted_at is null;

-- ---------------------------------------------------------------------------
-- Teaching & assessment
-- ---------------------------------------------------------------------------

create table public.sch_courses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  cohort_id uuid not null references public.sch_cohorts(id) on delete cascade,
  subject text not null,
  description text,
  teacher_id uuid references auth.users(id) on delete set null,
  year int not null default extract(year from now())::int,
  created_at timestamptz not null default now()
);
create index on public.sch_courses (cohort_id);

-- What is being covered in a given week / month / term / half-year / year.
create table public.sch_course_plans (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.sch_courses(id) on delete cascade,
  period public.sch_period not null,
  label text not null,          -- "Week 3", "March", "Term 1", "Mid-year", "2026"
  term smallint check (term between 1 and 4),
  start_date date,
  end_date date,
  topics text,
  objectives text,
  created_at timestamptz not null default now()
);
create index on public.sch_course_plans (course_id);

create table public.sch_assessments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.sch_courses(id) on delete cascade,
  title text not null,
  kind public.sch_assessment_kind not null default 'test',
  period public.sch_period not null default 'term',
  term smallint not null default 1 check (term between 1 and 4),
  due_date date,
  max_score numeric not null default 100 check (max_score > 0),
  weight numeric not null default 1 check (weight >= 0),
  description text,
  -- Parents only see marks once the teacher releases them.
  released boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.sch_assessments (course_id);

create table public.sch_results (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.sch_assessments(id) on delete cascade,
  student_id uuid not null references public.sch_students(id) on delete cascade,
  score numeric,
  comment text,
  entered_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (assessment_id, student_id)
);
create index on public.sch_results (student_id);

-- Marks are aggregated live from sch_results; the report card row holds the
-- human parts (comments) and the publish switch that makes it visible to parents.
create table public.sch_report_cards (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  student_id uuid not null references public.sch_students(id) on delete cascade,
  year int not null,
  period_key text not null,      -- 'T1'..'T4', 'MID', 'FINAL'
  teacher_comment text,
  principal_comment text,
  days_absent int,
  subject_comments jsonb not null default '{}'::jsonb,
  published boolean not null default false,
  published_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (student_id, year, period_key)
);

-- ---------------------------------------------------------------------------
-- Sharing, messaging, live classes
-- ---------------------------------------------------------------------------

-- Files, links and notices, each aimed at one audience.
create table public.sch_resources (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  title text not null,
  body text,
  category text not null default 'notes', -- notes | worksheet | past_paper | video | link | notice | other
  file_path text,
  file_name text,
  link_url text,
  audience text not null default 'school' check (audience in ('school', 'staff', 'parents', 'grade', 'cohort', 'student')),
  audience_grade text,
  audience_cohort_id uuid references public.sch_cohorts(id) on delete cascade,
  audience_student_id uuid references public.sch_students(id) on delete cascade,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.sch_resources (school_id, created_at desc);

create table public.sch_conversations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  subject text not null,
  student_id uuid references public.sch_students(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table public.sch_conversation_members (
  conversation_id uuid not null references public.sch_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);
create index on public.sch_conversation_members (user_id);

create table public.sch_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.sch_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index on public.sch_messages (conversation_id, created_at);

create table public.sch_live_classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.sch_schools(id) on delete cascade,
  cohort_id uuid references public.sch_cohorts(id) on delete cascade, -- null = whole school (assembly)
  title text not null,
  description text,
  starts_at timestamptz not null,
  duration_minutes int not null default 45,
  host_id uuid not null references auth.users(id) on delete cascade,
  daily_room_name text,
  daily_room_url text,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended')),
  created_at timestamptz not null default now()
);
create index on public.sch_live_classes (school_id, starts_at);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies never recurse)
-- ---------------------------------------------------------------------------

create or replace function public.sch_is_member(p_school uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from sch_members where school_id = p_school and user_id = auth.uid());
$$;

create or replace function public.sch_has_role(p_school uuid, p_roles public.sch_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_role_assignments
    where school_id = p_school and user_id = auth.uid() and role = any (p_roles)
  );
$$;

-- Super admin, or an admin with no scope (i.e. principal / deputy).
create or replace function public.sch_is_leader(p_school uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_role_assignments
    where school_id = p_school and user_id = auth.uid()
      and (role = 'super_admin'
           or (role = 'admin' and cohort_id is null and grade is null and sport is null))
  );
$$;

create or replace function public.sch_is_staff(p_school uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.sch_has_role(p_school, array['super_admin', 'admin', 'teacher', 'coach']::public.sch_role[]);
$$;

create or replace function public.sch_user_manages_cohort(p_user uuid, p_cohort uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from sch_cohorts c
    join sch_role_assignments a on a.school_id = c.school_id and a.user_id = p_user
    where c.id = p_cohort and (
      a.role = 'super_admin'
      or (a.role = 'admin' and a.cohort_id is null and a.grade is null and a.sport is null)
      or (a.role in ('admin', 'teacher', 'coach') and a.cohort_id = c.id)
      or (a.role in ('admin', 'teacher') and a.cohort_id is null and c.kind = 'class' and a.grade = c.grade)
      or (a.role in ('admin', 'coach') and a.cohort_id is null and c.kind = 'team' and a.sport = c.sport)
    )
  );
$$;

create or replace function public.sch_manages_cohort(p_cohort uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.sch_user_manages_cohort(auth.uid(), p_cohort);
$$;

create or replace function public.sch_is_guardian(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from sch_guardians where student_id = p_student and user_id = auth.uid());
$$;

-- Guardian of any student in the cohort.
create or replace function public.sch_is_cohort_parent(p_cohort uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_cohort_students cs
    join sch_guardians g on g.student_id = cs.student_id
    where cs.cohort_id = p_cohort and g.user_id = auth.uid()
  );
$$;

create or replace function public.sch_manages_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_students s where s.id = p_student and public.sch_is_leader(s.school_id)
  ) or exists (
    select 1 from sch_cohort_students cs where cs.student_id = p_student and public.sch_manages_cohort(cs.cohort_id)
  );
$$;

create or replace function public.sch_course_cohort(p_course uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select cohort_id from sch_courses where id = p_course;
$$;

create or replace function public.sch_can_view_course(p_course uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_courses c
    where c.id = p_course
      and (public.sch_is_staff(c.school_id) or public.sch_is_cohort_parent(c.cohort_id))
  );
$$;

create or replace function public.sch_manages_course(p_course uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_courses c
    where c.id = p_course and (c.teacher_id = auth.uid() or public.sch_manages_cohort(c.cohort_id))
  );
$$;

create or replace function public.sch_assessment_course(p_assessment uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select course_id from sch_assessments where id = p_assessment;
$$;

create or replace function public.sch_in_conversation(p_conversation uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_conversation_members where conversation_id = p_conversation and user_id = auth.uid()
  );
$$;

-- Audience check shared by resources/notices.
create or replace function public.sch_can_see_audience(
  p_school uuid, p_audience text, p_grade text, p_cohort uuid, p_student uuid, p_owner uuid
) returns boolean language sql stable security definer set search_path = public as $$
  select
    p_owner = auth.uid()
    or public.sch_is_leader(p_school)
    or (public.sch_is_member(p_school) and (
         p_audience = 'school'
      or (p_audience = 'staff' and public.sch_is_staff(p_school))
      or (p_audience = 'parents')
      or (p_audience = 'grade' and (
            public.sch_is_staff(p_school)
            or exists (select 1 from sch_guardians g join sch_students s on s.id = g.student_id
                       where g.user_id = auth.uid() and s.school_id = p_school and s.grade = p_grade)))
      or (p_audience = 'cohort' and (public.sch_manages_cohort(p_cohort) or public.sch_is_cohort_parent(p_cohort)))
      or (p_audience = 'student' and (public.sch_is_guardian(p_student) or public.sch_manages_student(p_student)))
    ));
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.sch_schools enable row level security;
alter table public.sch_members enable row level security;
alter table public.sch_cohorts enable row level security;
alter table public.sch_role_assignments enable row level security;
alter table public.sch_students enable row level security;
alter table public.sch_cohort_students enable row level security;
alter table public.sch_guardians enable row level security;
alter table public.sch_invites enable row level security;
alter table public.sch_courses enable row level security;
alter table public.sch_course_plans enable row level security;
alter table public.sch_assessments enable row level security;
alter table public.sch_results enable row level security;
alter table public.sch_report_cards enable row level security;
alter table public.sch_resources enable row level security;
alter table public.sch_conversations enable row level security;
alter table public.sch_conversation_members enable row level security;
alter table public.sch_messages enable row level security;
alter table public.sch_live_classes enable row level security;

-- Schools (created only through sch_register_school)
create policy "members read school" on public.sch_schools for select using (public.sch_is_member(id));
create policy "super admin updates school" on public.sch_schools for update
  using (public.sch_has_role(id, array['super_admin']::public.sch_role[]));

-- Members: staff see everyone; parents see themselves and staff (so they can message them).
create policy "read members" on public.sch_members for select using (
  user_id = auth.uid()
  or public.sch_is_staff(school_id)
  or (public.sch_is_member(school_id) and exists (
        select 1 from public.sch_role_assignments a
        where a.school_id = sch_members.school_id and a.user_id = sch_members.user_id and a.role <> 'parent'))
);
create policy "admins manage members" on public.sch_members for all
  using (public.sch_has_role(school_id, array['super_admin', 'admin']::public.sch_role[]))
  with check (public.sch_has_role(school_id, array['super_admin', 'admin']::public.sch_role[]));
create policy "update own member row" on public.sch_members for update using (user_id = auth.uid());

-- Role assignments: only super admins can hand out admin/super_admin.
create policy "read roles" on public.sch_role_assignments for select using (
  user_id = auth.uid() or public.sch_is_member(school_id)
);
create policy "admins insert roles" on public.sch_role_assignments for insert with check (
  public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  or (public.sch_has_role(school_id, array['admin']::public.sch_role[]) and role in ('teacher', 'coach', 'parent'))
);
create policy "admins delete roles" on public.sch_role_assignments for delete using (
  public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  or (public.sch_has_role(school_id, array['admin']::public.sch_role[]) and role in ('teacher', 'coach', 'parent'))
);

-- Cohorts: every member may read names; admins manage.
create policy "members read cohorts" on public.sch_cohorts for select using (public.sch_is_member(school_id));
create policy "admins manage cohorts" on public.sch_cohorts for all
  using (public.sch_has_role(school_id, array['super_admin', 'admin']::public.sch_role[]))
  with check (public.sch_has_role(school_id, array['super_admin', 'admin']::public.sch_role[]));

-- Students: staff see the school roll; parents see only their own children.
create policy "read students" on public.sch_students for select using (
  public.sch_is_staff(school_id) or public.sch_is_guardian(id)
);
create policy "staff add students" on public.sch_students for insert with check (
  public.sch_has_role(school_id, array['super_admin', 'admin', 'teacher']::public.sch_role[])
);
create policy "managers edit students" on public.sch_students for update using (
  public.sch_has_role(school_id, array['super_admin', 'admin']::public.sch_role[]) or public.sch_manages_student(id)
);
create policy "admins delete students" on public.sch_students for delete using (
  public.sch_has_role(school_id, array['super_admin', 'admin']::public.sch_role[])
);

create policy "read cohort students" on public.sch_cohort_students for select using (
  public.sch_manages_cohort(cohort_id) or public.sch_is_guardian(student_id)
  or exists (select 1 from public.sch_cohorts c where c.id = cohort_id and public.sch_is_staff(c.school_id))
);
create policy "managers edit cohort students" on public.sch_cohort_students for all
  using (public.sch_manages_cohort(cohort_id)) with check (public.sch_manages_cohort(cohort_id));

create policy "read guardians" on public.sch_guardians for select using (
  user_id = auth.uid() or public.sch_is_staff(school_id)
);
create policy "staff manage guardians" on public.sch_guardians for all
  using (public.sch_has_role(school_id, array['super_admin', 'admin', 'teacher']::public.sch_role[]))
  with check (public.sch_has_role(school_id, array['super_admin', 'admin', 'teacher']::public.sch_role[]));

create policy "staff read invites" on public.sch_invites for select using (public.sch_is_staff(school_id));
create policy "staff create invites" on public.sch_invites for insert with check (
  public.sch_has_role(school_id, array['super_admin']::public.sch_role[])
  or (public.sch_has_role(school_id, array['admin']::public.sch_role[]) and role in ('teacher', 'coach', 'parent'))
  or (public.sch_has_role(school_id, array['teacher', 'coach']::public.sch_role[]) and role = 'parent')
);
create policy "staff delete invites" on public.sch_invites for delete using (
  invited_by = auth.uid() or public.sch_has_role(school_id, array['super_admin', 'admin']::public.sch_role[])
);

-- Courses & plans & assessments
create policy "read courses" on public.sch_courses for select using (public.sch_can_view_course(id));
create policy "managers write courses" on public.sch_courses for insert with check (public.sch_manages_cohort(cohort_id));
create policy "managers update courses" on public.sch_courses for update using (public.sch_manages_course(id));
create policy "managers delete courses" on public.sch_courses for delete using (public.sch_manages_course(id));

create policy "read plans" on public.sch_course_plans for select using (public.sch_can_view_course(course_id));
create policy "managers write plans" on public.sch_course_plans for all
  using (public.sch_manages_course(course_id)) with check (public.sch_manages_course(course_id));

create policy "read assessments" on public.sch_assessments for select using (public.sch_can_view_course(course_id));
create policy "managers write assessments" on public.sch_assessments for all
  using (public.sch_manages_course(course_id)) with check (public.sch_manages_course(course_id));

-- Results: teachers of the course; parents only for their own child once released.
create policy "read results" on public.sch_results for select using (
  public.sch_manages_course(public.sch_assessment_course(assessment_id))
  or (public.sch_is_guardian(student_id)
      and exists (select 1 from public.sch_assessments a where a.id = assessment_id and a.released))
);
create policy "managers write results" on public.sch_results for all
  using (public.sch_manages_course(public.sch_assessment_course(assessment_id)))
  with check (public.sch_manages_course(public.sch_assessment_course(assessment_id)));

create policy "read report cards" on public.sch_report_cards for select using (
  public.sch_manages_student(student_id) or (published and public.sch_is_guardian(student_id))
);
create policy "managers write report cards" on public.sch_report_cards for all
  using (public.sch_manages_student(student_id)) with check (public.sch_manages_student(student_id));

-- Resources & notices
create policy "read resources" on public.sch_resources for select using (
  public.sch_can_see_audience(school_id, audience, audience_grade, audience_cohort_id, audience_student_id, uploaded_by)
);
create policy "staff share resources" on public.sch_resources for insert with check (
  public.sch_is_staff(school_id) and uploaded_by = auth.uid()
);
create policy "owner or leader removes resources" on public.sch_resources for delete using (
  uploaded_by = auth.uid() or public.sch_is_leader(school_id)
);

-- Messaging (conversations are created via sch_start_conversation)
create policy "read own conversations" on public.sch_conversations for select using (public.sch_in_conversation(id));
create policy "read conversation members" on public.sch_conversation_members for select using (public.sch_in_conversation(conversation_id));
create policy "mark own read" on public.sch_conversation_members for update using (user_id = auth.uid());
create policy "read messages" on public.sch_messages for select using (public.sch_in_conversation(conversation_id));
create policy "send messages" on public.sch_messages for insert with check (
  sender_id = auth.uid() and public.sch_in_conversation(conversation_id)
);

-- Live classes
create policy "read live classes" on public.sch_live_classes for select using (
  public.sch_is_staff(school_id)
  or (cohort_id is null and public.sch_is_member(school_id))
  or (cohort_id is not null and public.sch_is_cohort_parent(cohort_id))
);
create policy "staff schedule live classes" on public.sch_live_classes for insert with check (
  host_id = auth.uid() and public.sch_is_staff(school_id)
  and (cohort_id is null or public.sch_manages_cohort(cohort_id) or public.sch_is_leader(school_id))
);
create policy "host updates live classes" on public.sch_live_classes for update using (
  host_id = auth.uid() or public.sch_is_leader(school_id)
);
create policy "host deletes live classes" on public.sch_live_classes for delete using (
  host_id = auth.uid() or public.sch_is_leader(school_id)
);

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Register a school; the caller becomes its super admin.
create or replace function public.sch_register_school(
  p_name text, p_full_name text, p_email text default null, p_phone text default null, p_address text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_school uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'School name is required.'; end if;

  insert into sch_schools (name, email, phone, address, created_by)
  values (trim(p_name), p_email, p_phone, p_address, auth.uid())
  returning id into v_school;

  insert into sch_members (school_id, user_id, full_name, email, phone)
  values (v_school, auth.uid(), coalesce(p_full_name, ''),
          (select email from auth.users where id = auth.uid()), p_phone);

  insert into sch_role_assignments (school_id, user_id, role) values (v_school, auth.uid(), 'super_admin');
  return v_school;
end;
$$;

-- Turn any pending invites for the signed-in email into memberships, roles and child links.
create or replace function public.sch_claim_invites(p_full_name text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_count int := 0;
  inv record;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then return 0; end if;

  for inv in select * from sch_invites where lower(email) = v_email and accepted_at is null loop
    insert into sch_members (school_id, user_id, full_name, email)
    values (inv.school_id, auth.uid(), coalesce(nullif(inv.full_name, ''), p_full_name, ''), v_email)
    on conflict (school_id, user_id) do nothing;

    if not exists (
      select 1 from sch_role_assignments a
      where a.school_id = inv.school_id and a.user_id = auth.uid() and a.role = inv.role
        and a.cohort_id is not distinct from inv.cohort_id and a.grade is not distinct from inv.grade
        and a.sport is not distinct from inv.sport and a.subject is not distinct from inv.subject
    ) then
      insert into sch_role_assignments (school_id, user_id, role, cohort_id, grade, sport, subject)
      values (inv.school_id, auth.uid(), inv.role, inv.cohort_id, inv.grade, inv.sport, inv.subject);
    end if;

    if inv.student_id is not null then
      insert into sch_guardians (school_id, student_id, user_id, relationship)
      values (inv.school_id, inv.student_id, auth.uid(), coalesce(inv.relationship, 'Parent'))
      on conflict (student_id, user_id) do nothing;
    end if;

    update sch_invites set accepted_at = now() where id = inv.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Start a conversation. Parents may only message staff; staff may message anyone in the school.
create or replace function public.sch_start_conversation(
  p_school uuid, p_recipients uuid[], p_subject text, p_body text, p_student uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_conv uuid;
  v_recipient uuid;
begin
  if not public.sch_is_member(p_school) then raise exception 'You are not part of this school.'; end if;
  if coalesce(array_length(p_recipients, 1), 0) = 0 then raise exception 'Choose who to send the message to.'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Please write a message.'; end if;

  foreach v_recipient in array p_recipients loop
    if not exists (select 1 from sch_members where school_id = p_school and user_id = v_recipient) then
      raise exception 'One of the recipients is not part of this school.';
    end if;
    if not public.sch_is_staff(p_school) and not exists (
      select 1 from sch_role_assignments where school_id = p_school and user_id = v_recipient and role <> 'parent'
    ) then
      raise exception 'Parents can message teachers, coaches and the school office.';
    end if;
  end loop;

  insert into sch_conversations (school_id, subject, student_id, created_by)
  values (p_school, coalesce(nullif(trim(p_subject), ''), 'Message'), p_student, auth.uid())
  returning id into v_conv;

  insert into sch_conversation_members (conversation_id, user_id, last_read_at) values (v_conv, auth.uid(), now());
  insert into sch_conversation_members (conversation_id, user_id)
  select v_conv, r from unnest(p_recipients) r where r <> auth.uid()
  on conflict do nothing;

  insert into sch_messages (conversation_id, sender_id, body) values (v_conv, auth.uid(), trim(p_body));
  return v_conv;
end;
$$;

create or replace function public.sch_touch_conversation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update sch_conversations set last_message_at = new.created_at where id = new.conversation_id;
  update sch_conversation_members set last_read_at = new.created_at
    where conversation_id = new.conversation_id and user_id = new.sender_id;
  return new;
end;
$$;
create trigger sch_messages_touch after insert on public.sch_messages
  for each row execute function public.sch_touch_conversation();

-- Used by the AI API (service role) before issuing a video token for a live class.
create or replace function public.sch_user_can_join_live_class(p_class uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_live_classes lc
    where lc.id = p_class and (
      lc.host_id = p_user
      or exists (select 1 from sch_role_assignments a where a.school_id = lc.school_id and a.user_id = p_user and a.role <> 'parent')
      or (lc.cohort_id is null and exists (select 1 from sch_members m where m.school_id = lc.school_id and m.user_id = p_user))
      or exists (select 1 from sch_cohort_students cs join sch_guardians g on g.student_id = cs.student_id
                 where cs.cohort_id = lc.cohort_id and g.user_id = p_user)
    )
  );
$$;
revoke execute on function public.sch_user_can_join_live_class(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.sch_user_manages_cohort(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Demo data: fills a school with classes, teams, learners, courses and marks so
-- a pilot presentation has something real to click through. The caller is linked
-- as a parent of one learner so the Parent view can be shown from the same login.
-- ---------------------------------------------------------------------------
create or replace function public.sch_seed_demo(p_school uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_year int := extract(year from now())::int;
  v_class uuid;
  v_team uuid;
  v_course uuid;
  v_assess uuid;
  v_student uuid;
  v_first_child uuid;
  v_class_ids uuid[] := '{}';
  v_i int;
  v_t int;
  v_subject text;
  v_firsts text[] := array['Lerato','Thabo','Ayanda','Sipho','Naledi','Kagiso','Zanele','Bongani','Amahle','Lwazi',
                           'Palesa','Tumelo','Nomvula','Karabo','Refilwe','Mpho','Anele','Tshepo','Lindiwe','Musa',
                           'Emma','Liam','Aisha','Daniel'];
  v_lasts text[] := array['Mokoena','Dlamini','Nkosi','Khumalo','Ndlovu','Mahlangu','Botha','Naidoo','Molefe','Zulu',
                          'van Wyk','Sithole','Mthembu','Pillay','Mabaso','Radebe'];
  v_subjects text[] := array['Mathematics','English Home Language','Natural Sciences','Life Skills'];
  v_kinds public.sch_assessment_kind[] := array['test','assignment','assessment','exam']::public.sch_assessment_kind[];
begin
  if not public.sch_has_role(p_school, array['super_admin']::public.sch_role[]) then
    raise exception 'Only the super admin can load demo data.';
  end if;

  -- Classes
  foreach v_subject in array array['4A','4B','5A'] loop
    insert into sch_cohorts (school_id, kind, name, grade, class_label)
    values (p_school, 'class', 'Grade ' || v_subject, 'Grade ' || left(v_subject, 1), v_subject)
    returning id into v_class;
    v_class_ids := v_class_ids || v_class;
  end loop;

  -- Teams
  insert into sch_cohorts (school_id, kind, name, sport, age_group, gender)
  values (p_school, 'team', 'U13 Boys Rugby', 'Rugby', 'U13', 'boys') returning id into v_team;
  insert into sch_cohorts (school_id, kind, name, sport, age_group, gender)
  values (p_school, 'team', 'U13 Girls Netball', 'Netball', 'U13', 'girls');
  insert into sch_cohorts (school_id, kind, name, sport, age_group, gender)
  values (p_school, 'team', 'U11 Mixed Soccer', 'Soccer', 'U11', 'mixed');

  -- Learners, 8 per class
  for v_i in 0 .. 23 loop
    insert into sch_students (school_id, first_name, last_name, grade, student_number, gender)
    values (p_school, v_firsts[v_i + 1], v_lasts[(v_i % 16) + 1],
            case when v_i < 16 then 'Grade 4' else 'Grade 5' end,
            'S' || lpad((1001 + v_i)::text, 5, '0'),
            case when v_i % 2 = 0 then 'girl' else 'boy' end)
    returning id into v_student;
    if v_first_child is null then v_first_child := v_student; end if;
    insert into sch_cohort_students values (v_class_ids[(v_i / 8) + 1], v_student);
    if v_i % 2 = 1 and v_i < 16 then insert into sch_cohort_students values (v_team, v_student); end if;
  end loop;

  -- Courses, plans, assessments and marks for every class
  for v_i in 1 .. array_length(v_class_ids, 1) loop
    foreach v_subject in array v_subjects loop
      insert into sch_courses (school_id, cohort_id, subject, description, teacher_id, year)
      values (p_school, v_class_ids[v_i], v_subject, v_subject || ' for the ' || v_year || ' academic year', v_me, v_year)
      returning id into v_course;

      insert into sch_course_plans (course_id, period, label, term, topics, objectives) values
        (v_course, 'annual', v_year::text, null, 'Full CAPS curriculum for ' || v_subject, 'Meet the grade-level outcomes'),
        (v_course, 'biannual', 'Mid-year', null, 'Terms 1 and 2 content', 'Prepare for the mid-year exam'),
        (v_course, 'term', 'Term 1', 1, 'Foundations and revision', 'Consolidate previous grade'),
        (v_course, 'term', 'Term 2', 2, 'Core concepts', 'Apply concepts to problems'),
        (v_course, 'month', 'February', 1, 'Introduction unit', 'Settle into routines'),
        (v_course, 'week', 'Week 1', 1, 'Baseline activities', 'Find each learner''s starting point');

      for v_t in 1 .. 2 loop
        for v_subject_idx in 1 .. 3 loop
          insert into sch_assessments (course_id, title, kind, period, term, due_date, max_score, weight, released)
          values (v_course,
                  initcap(v_kinds[v_subject_idx]::text) || ' ' || v_subject_idx || ' (Term ' || v_t || ')',
                  v_kinds[v_subject_idx],
                  (case v_subject_idx when 1 then 'week' when 2 then 'month' else 'term' end)::public.sch_period,
                  v_t,
                  make_date(v_year, 2 + (v_t - 1) * 3 + v_subject_idx - 1, 15),
                  case v_subject_idx when 1 then 20 when 2 then 50 else 100 end,
                  v_subject_idx,
                  true)
          returning id into v_assess;

          insert into sch_results (assessment_id, student_id, score, entered_by)
          select v_assess, cs.student_id,
                 round(((0.45 + random() * 0.5) * (case v_subject_idx when 1 then 20 when 2 then 50 else 100 end))::numeric, 0),
                 v_me
          from sch_cohort_students cs where cs.cohort_id = v_class_ids[v_i];
        end loop;
      end loop;

      -- An upcoming, unreleased Term 3 test so the "upcoming" view has something to show.
      insert into sch_assessments (course_id, title, kind, period, term, due_date, max_score, weight, released)
      values (v_course, 'Term 3 Test', 'test', 'term', 3, (now() + interval '9 days')::date, 50, 2, false);
    end loop;
  end loop;

  -- Notices & a resource
  insert into sch_resources (school_id, title, body, category, audience, uploaded_by) values
    (p_school, 'Welcome to TutorMina Schools', 'All class notices, homework and report cards will now be shared here. Tap any item to open it.', 'notice', 'school', v_me),
    (p_school, 'Sports day – Friday', 'Learners should wear their house colours and bring a water bottle.', 'notice', 'parents', v_me),
    (p_school, 'Grade 4 Maths: times tables practice', 'Practise the 6, 7 and 8 times tables every evening this week.', 'worksheet', 'grade', v_me);
  update sch_resources set audience_grade = 'Grade 4' where school_id = p_school and audience = 'grade' and audience_grade is null;

  -- A live class later today
  insert into sch_live_classes (school_id, cohort_id, title, description, starts_at, duration_minutes, host_id)
  values (p_school, v_class_ids[1], 'Grade 4A Maths revision', 'Fractions revision before the Term 3 test.',
          date_trunc('hour', now()) + interval '2 hours', 45, v_me);

  -- Let the presenter preview the Parent experience.
  insert into sch_guardians (school_id, student_id, user_id, relationship)
  values (p_school, v_first_child, v_me, 'Parent') on conflict do nothing;
  if not exists (select 1 from sch_role_assignments where school_id = p_school and user_id = v_me and role = 'parent') then
    insert into sch_role_assignments (school_id, user_id, role) values (p_school, v_me, 'parent');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants, realtime, storage
-- ---------------------------------------------------------------------------

grant usage on type public.sch_role, public.sch_cohort_kind, public.sch_gender, public.sch_period, public.sch_assessment_kind to authenticated;
grant select, insert, update, delete on
  public.sch_schools, public.sch_members, public.sch_cohorts, public.sch_role_assignments, public.sch_students,
  public.sch_cohort_students, public.sch_guardians, public.sch_invites, public.sch_courses, public.sch_course_plans,
  public.sch_assessments, public.sch_results, public.sch_report_cards, public.sch_resources, public.sch_conversations,
  public.sch_conversation_members, public.sch_messages, public.sch_live_classes
to authenticated;

alter publication supabase_realtime add table public.sch_messages;

-- Private bucket; files are stored under <school_id>/... and read via signed URLs.
insert into storage.buckets (id, name, public) values ('school-files', 'school-files', false)
on conflict (id) do nothing;

create policy "school members read school files" on storage.objects for select to authenticated
  using (bucket_id = 'school-files' and public.sch_is_member(((storage.foldername(name))[1])::uuid));
create policy "school staff upload school files" on storage.objects for insert to authenticated
  with check (bucket_id = 'school-files' and public.sch_is_staff(((storage.foldername(name))[1])::uuid));
create policy "school leaders delete school files" on storage.objects for delete to authenticated
  using (bucket_id = 'school-files' and (owner = auth.uid() or public.sch_is_leader(((storage.foldername(name))[1])::uuid)));
