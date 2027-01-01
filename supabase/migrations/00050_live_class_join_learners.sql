-- Who may join a live class, now that learners have their own accounts (00046).
-- The old rule let every role except 'parent' into every class in the school, which was written
-- when only staff had other roles. Learner and class rep roles are now limited, like parents, to
-- whole-school classes and the classes they belong to.
create or replace function public.sch_user_can_join_live_class(p_class uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sch_live_classes lc
    where lc.id = p_class and (
      lc.host_id = p_user
      or exists (select 1 from sch_role_assignments a
                 where a.school_id = lc.school_id and a.user_id = p_user
                   and a.role::text in ('super_admin', 'admin', 'teacher', 'coach'))
      or (lc.cohort_id is null and exists (select 1 from sch_members m where m.school_id = lc.school_id and m.user_id = p_user))
      or exists (select 1 from sch_cohort_students cs
                 join sch_students s on s.id = cs.student_id
                 where cs.cohort_id = lc.cohort_id
                   and (s.user_id = p_user or s.parent_user_id = p_user
                        or exists (select 1 from sch_guardians g where g.student_id = s.id and g.user_id = p_user)))
    )
  );
$$;
revoke execute on function public.sch_user_can_join_live_class(uuid, uuid) from public, anon, authenticated;
