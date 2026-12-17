-- TutorMina Schools: oversight roles are read-only over teaching content, and learner
-- access to shared resources is scoped to enrolment, grade and class.
--
-- Rules implemented here:
--   * Super Admin and Admin (oversight) may read class details, the class register,
--     syllabus landmarks, assessments and marks, and published resources. They may
--     NOT read Teacher's Room drafts, and may NOT create, edit or delete syllabus,
--     marks, resources or resource shares. Class structure (classes, teachers, rosters)
--     remains managed by admins as before.
--   * Teachers and coaches own their class material: landmarks, marks, resources and
--     shares are writable only for classes they teach.
--   * Students and parents see a class resource only when the student is enrolled in
--     that class by the teacher, the student's grade matches the class grade (and the
--     resource's grade if one is set), and, if the teacher shared it with named
--     students, the student is one of them.

begin;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Super Admin or Admin: oversight, read-only over teaching content.
create or replace function public.sch_is_oversight(p_school uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.sch_has_role(p_school, array['super_admin', 'admin']::public.sch_role[]);
$$;

-- The current user teaches this class (teacher/coach assignment or the class's teacher).
-- Admins are deliberately excluded: they manage structure, not teaching content.
create or replace function public.sch_teaches_cohort(p_cohort uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sch_cohorts c
    join public.sch_role_assignments t on t.school_id = c.school_id and t.user_id = auth.uid()
    where c.id = p_cohort and c.teacher_id = auth.uid() and t.role::text in ('teacher', 'coach')
  )
  or exists (
    select 1
    from public.sch_cohorts c
    join public.sch_role_assignments a
      on a.school_id = c.school_id and a.user_id = auth.uid()
    where c.id = p_cohort and (
         (a.role::text in ('teacher', 'coach') and a.cohort_id = c.id)
      or (a.role::text = 'teacher' and a.cohort_id is null and c.kind = 'class' and a.grade = c.grade)
      or (a.role::text = 'coach' and a.cohort_id is null and c.kind = 'team' and a.sport = c.sport)
    )
  );
$$;

-- The current user is a teacher or coach in this school (for write permissions).
create or replace function public.sch_is_teacher_or_coach(p_school uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.sch_has_role(p_school, array['teacher', 'coach']::public.sch_role[]);
$$;

-- A student/parent of the user is enrolled in this class at the class's grade.
create or replace function public.sch_learner_in_class_scope(p_cohort uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.sch_cohorts c
    join public.sch_cohort_students cs on cs.cohort_id = c.id
    join public.sch_students s on s.id = cs.student_id
    where c.id = p_cohort
      and (c.grade is null or s.grade = c.grade)
      and public.sch_is_student_or_parent(s.id)
  );
$$;

-- Learner (student/parent/class rep) may read this resource.
create or replace function public.sch_learner_can_read_resource(p_resource uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.sch_resources r
    join public.sch_cohort_students cs on cs.cohort_id = r.audience_cohort_id
    join public.sch_cohorts c on c.id = cs.cohort_id
    join public.sch_students s on s.id = cs.student_id
    where r.id = p_resource
      and r.audience = 'cohort'
      and (c.grade is null or s.grade = c.grade)
      and (r.audience_grade is null or s.grade = r.audience_grade)
      and public.sch_is_student_or_parent(s.id)
      and (
        not exists (select 1 from public.sch_resource_shares rs where rs.resource_id = r.id)
        or exists (
          select 1 from public.sch_resource_shares rs
          where rs.resource_id = r.id and rs.student_id = s.id
        )
      )
  )
  or exists (
    select 1 from public.sch_resources r
    where r.id = p_resource
      and r.audience = 'student'
      and public.sch_is_student_or_parent(r.audience_student_id)
  );
$$;

-- Owner of a resource (the teacher who uploaded or shared it).
create or replace function public.sch_manages_resource(p_resource uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sch_resources r
    where r.id = p_resource and r.uploaded_by = auth.uid()
  );
$$;

-- Landmark managers: the teacher of its class (oversight is read-only).
create or replace function public.sch_manages_landmark(p_landmark uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sch_landmarks l
    where l.id = p_landmark
      and ((l.teacher_id = auth.uid() and public.sch_is_teacher_or_coach(l.school_id)) or public.sch_teaches_cohort(l.cohort_id))
  );
$$;

-- Course managers: the teacher of its class (oversight is read-only).
create or replace function public.sch_manages_course(p_course uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sch_courses c
    where c.id = p_course
      and ((c.teacher_id = auth.uid() and public.sch_is_teacher_or_coach(c.school_id)) or public.sch_teaches_cohort(c.cohort_id))
  );
$$;

-- ---------------------------------------------------------------------------
-- sch_cohorts: class details. Leaders manage structure (unchanged), all members read.
-- ---------------------------------------------------------------------------
-- (policies unchanged)

-- ---------------------------------------------------------------------------
-- sch_resources
-- ---------------------------------------------------------------------------
drop policy if exists "read resources" on public.sch_resources;
create policy "read resources" on public.sch_resources
  for select using (
       uploaded_by = auth.uid()
    or public.sch_is_oversight(school_id)
    or (public.sch_is_teacher_or_coach(school_id) and audience_cohort_id is not null
        and public.sch_teaches_cohort(audience_cohort_id))
    or (public.sch_is_member(school_id) and public.sch_learner_can_read_resource(id))
  );

drop policy if exists "staff share resources" on public.sch_resources;
drop policy if exists "teachers share resources" on public.sch_resources;
create policy "teachers share resources" on public.sch_resources
  for insert with check (
       uploaded_by = auth.uid()
    and public.sch_is_teacher_or_coach(school_id)
    and audience = 'cohort'
    and audience_cohort_id is not null
    and public.sch_teaches_cohort(audience_cohort_id)
  );

drop policy if exists "owner or leader removes resources" on public.sch_resources;
drop policy if exists "owner removes resources" on public.sch_resources;
create policy "owner removes resources" on public.sch_resources
  for delete using (uploaded_by = auth.uid());

-- ---------------------------------------------------------------------------
-- sch_resource_shares: only the owner shares; learners and oversight read
-- ---------------------------------------------------------------------------
drop policy if exists "read resource shares" on public.sch_resource_shares;
create policy "read resource shares" on public.sch_resource_shares
  for select using (
       public.sch_is_student_or_parent(student_id)
    or public.sch_manages_resource(resource_id)
    or exists (
         select 1 from public.sch_resources r
         where r.id = resource_id and public.sch_is_oversight(r.school_id)
       )
  );

drop policy if exists "staff manage resource shares" on public.sch_resource_shares;
drop policy if exists "owner manages resource shares" on public.sch_resource_shares;
create policy "owner manages resource shares" on public.sch_resource_shares
  for all using (public.sch_manages_resource(resource_id))
  with check (public.sch_manages_resource(resource_id));

-- ---------------------------------------------------------------------------
-- sch_staging_materials: Teacher's Room drafts are private to their teacher
-- ---------------------------------------------------------------------------
drop policy if exists "owner manages staging materials" on public.sch_staging_materials;
create policy "owner manages staging materials" on public.sch_staging_materials
  for all using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and public.sch_is_teacher_or_coach(school_id));

-- ---------------------------------------------------------------------------
-- sch_landmarks (syllabus): teachers write; oversight and class learners read
-- ---------------------------------------------------------------------------
drop policy if exists "manage landmarks" on public.sch_landmarks;
create policy "manage landmarks" on public.sch_landmarks
  for all using (public.sch_manages_landmark(id) or public.sch_teaches_cohort(cohort_id))
  with check ((teacher_id = auth.uid() and public.sch_is_teacher_or_coach(school_id)) or public.sch_teaches_cohort(cohort_id));

drop policy if exists "read landmarks" on public.sch_landmarks;
create policy "read landmarks" on public.sch_landmarks
  for select using (
       public.sch_manages_landmark(id)
    or public.sch_teaches_cohort(cohort_id)
    or public.sch_is_oversight(school_id)
    or (assign_all and public.sch_is_cohort_learner_or_parent(cohort_id))
    or public.sch_user_assigned_to_landmark(id)
  );

-- ---------------------------------------------------------------------------
-- sch_landmark_assignments (marks against landmarks)
-- ---------------------------------------------------------------------------
drop policy if exists "manage landmark assignments" on public.sch_landmark_assignments;
create policy "manage landmark assignments" on public.sch_landmark_assignments
  for all using (public.sch_manages_landmark(landmark_id))
  with check (public.sch_manages_landmark(landmark_id));

drop policy if exists "read landmark assignments" on public.sch_landmark_assignments;
create policy "read landmark assignments" on public.sch_landmark_assignments
  for select using (
       -- learners see their own mark only once the teacher has released it
       (public.sch_is_student_or_parent(student_id) and released)
    or public.sch_manages_landmark(landmark_id)
    or exists (
         select 1 from public.sch_landmarks l
         where l.id = landmark_id and public.sch_is_oversight(l.school_id)
       )
  );

-- ---------------------------------------------------------------------------
-- sch_results (marks against assessments): teachers write; oversight reads
-- ---------------------------------------------------------------------------
drop policy if exists "read results" on public.sch_results;
create policy "read results" on public.sch_results
  for select using (
       public.sch_manages_course(public.sch_assessment_course(assessment_id))
    or (public.sch_is_student_or_parent(student_id) and exists (
          select 1 from public.sch_assessments a
          where a.id = assessment_id and a.released
        ))
    or exists (
         select 1 from public.sch_assessments a
         join public.sch_courses c on c.id = a.course_id
         where a.id = assessment_id and public.sch_is_oversight(c.school_id)
       )
  );

commit;
